require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  Partials,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder,
  Events,
  PermissionFlagsBits,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const PANEL_CHANNEL_ID = process.env.PANEL_CHANNEL_ID;
const LOG_CHANNEL_ID = process.env.LOG_CHANNEL_ID;
const DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'fares.json');
const PANEL_STATE_FILE = path.join(DATA_DIR, 'panel-state.json');

if (!TOKEN) {
  console.error('Hiányzó DISCORD_TOKEN a .env fájlban.');
  process.exit(1);
}

if (!PANEL_CHANNEL_ID) {
  console.error('Hiányzó PANEL_CHANNEL_ID a .env fájlban.');
  process.exit(1);
}

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const zones = [
  'Tierra Robada',
  'San Fierro',
  'Angel Pine',
  'Flint County',
  'Red County',
  'Los Santos',
];

const defaultFares = {
  'Tierra Robada': {
    'Tierra Robada': 0,
    'San Fierro': 1800,
    'Angel Pine': 4200,
    'Flint County': 3600,
    'Red County': 3000,
    'Los Santos': 7600,
  },
  'San Fierro': {
    'Tierra Robada': 1800,
    'San Fierro': 0,
    'Angel Pine': 3000,
    'Flint County': 2800,
    'Red County': 2200,
    'Los Santos': 6400,
  },
  'Angel Pine': {
    'Tierra Robada': 4200,
    'San Fierro': 3000,
    'Angel Pine': 0,
    'Flint County': 1600,
    'Red County': 3400,
    'Los Santos': 4200,
  },
  'Flint County': {
    'Tierra Robada': 3600,
    'San Fierro': 2800,
    'Angel Pine': 1600,
    'Flint County': 0,
    'Red County': 2000,
    'Los Santos': 2600,
  },
  'Red County': {
    'Tierra Robada': 3000,
    'San Fierro': 2200,
    'Angel Pine': 3400,
    'Flint County': 2000,
    'Red County': 0,
    'Los Santos': 3200,
  },
  'Los Santos': {
    'Tierra Robada': 7600,
    'San Fierro': 6400,
    'Angel Pine': 4200,
    'Flint County': 2600,
    'Red County': 3200,
    'Los Santos': 0,
  },
};

function buildEmptyFareTable() {
  const table = {};
  for (const from of zones) {
    table[from] = {};
    for (const to of zones) {
      table[from][to] = 0;
    }
  }
  return table;
}

function normalizeFareTable(source) {
  const table = buildEmptyFareTable();
  for (const from of zones) {
    for (const to of zones) {
      if (from === to) {
        const sameZoneValue = Number(source?.[from]?.[to]);
        table[from][to] = Number.isFinite(sameZoneValue) ? sameZoneValue : 0;
        continue;
      }
      const a = Number(source?.[from]?.[to]);
      const b = Number(source?.[to]?.[from]);
      const value = Number.isFinite(a) ? a : Number.isFinite(b) ? b : 0;
      table[from][to] = value;
      table[to][from] = value;
    }
  }
  return table;
}

function loadFares() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      const normalizedDefault = normalizeFareTable(defaultFares);
      fs.writeFileSync(DATA_FILE, JSON.stringify(normalizedDefault, null, 2), 'utf8');
      return normalizedDefault;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return normalizeFareTable(JSON.parse(raw));
  } catch (error) {
    console.error('Nem sikerült betölteni a fares.json fájlt, alapértékek használata.', error);
    return normalizeFareTable(defaultFares);
  }
}

function saveFares(fares) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(normalizeFareTable(fares), null, 2), 'utf8');
}

function loadPanelState() {
  try {
    if (!fs.existsSync(PANEL_STATE_FILE)) {
      return {};
    }
    return JSON.parse(fs.readFileSync(PANEL_STATE_FILE, 'utf8'));
  } catch (error) {
    console.error('Nem sikerült betölteni a panel-state.json fájlt.', error);
    return {};
  }
}

function savePanelState(state) {
  fs.writeFileSync(PANEL_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

let fares = loadFares();
let panelState = loadPanelState();

const userSessions = new Map();
const adminSessions = new Map();

function formatMoney(value) {
  return `${Number(value).toLocaleString('hu-HU')} $`;
}

async function logFare(interaction, from, to, price, mode = 'standard', standardPrice = null) {
  try {
    if (!LOG_CHANNEL_ID) return;

    const channel = await interaction.client.channels.fetch(LOG_CHANNEL_ID);
    if (!channel || !channel.isTextBased()) return;

    const fields = [
      { name: 'Felhasználó', value: `${interaction.user.tag}`, inline: true },
      { name: 'Honnan', value: from, inline: true },
      { name: 'Hová', value: to, inline: true },
      { name: 'Ár', value: formatMoney(price), inline: true },
      { name: 'Típus', value: mode === 'custom' ? 'Egyedi ár' : 'Standard ár', inline: true },
    ];

    if (mode === 'custom' && typeof standardPrice === 'number') {
      fields.push({ name: 'Alapár', value: formatMoney(standardPrice), inline: true });
    }

    const embed = new EmbedBuilder()
      .setTitle('📊 Új fuvardíj lekérés')
      .addFields(fields)
      .setTimestamp();

    await channel.send({ embeds: [embed] });
  } catch (err) {
    console.error('Log hiba:', err);
  }
}

function hasAdminPermission(member) {
  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild)
  );
}

function buildPriceListEmbeds() {
  const lines = zones.map((from) => {
    const inner = zones.map((to) => `• ${to}: ${formatMoney(fares[from][to] ?? 0)}`).join('\n');
    return { name: from, value: inner };
  });

  const firstEmbed = new EmbedBuilder()
    .setTitle('📋 Teljes árlista')
    .setDescription('Az aktuális, mentett zónaárak.')
    .setTimestamp();

  const secondEmbed = new EmbedBuilder().setTimestamp();

  lines.forEach((field, index) => {
    if (index < 3) {
      firstEmbed.addFields(field);
    } else {
      secondEmbed.addFields(field);
    }
  });

  return [firstEmbed, secondEmbed];
}

function buildPublicPanelEmbed() {
  return new EmbedBuilder()
    .setTitle('🚕 SeeMTA Taxi díjkalkulátor')
    .setDescription(
      [
        'Ez a csatorna a fix, zónás fuvardíjak lekérdezésére szolgál.',
        '',
        'Használat:',
        '1. Kattints a **Kalkulátor megnyitása** gombra',
        '2. Válaszd ki az indulási és érkezési zónát',
        '3. Kérd le a standard árat vagy adj meg egyedi árat',
        '',
        'Az összes aktuális díjat a **Teljes árlista** gomb mutatja meg.',
        'Adminok ugyaninnen tudják megnyitni az **Árak szerkesztése** panelt.',
      ].join('\n')
    )
    .setFooter({ text: 'A panel folyamatosan elérhető ebben a csatornában.' })
    .setTimestamp();
}

function buildPublicPanelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('panel_open_user')
        .setLabel('Kalkulátor megnyitása')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('panel_view_prices')
        .setLabel('Teljes árlista')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('panel_open_admin')
        .setLabel('Árak szerkesztése')
        .setStyle(ButtonStyle.Primary)
    ),
  ];
}

function buildUserEmbed(state) {
  const from = state.from || '—';
  const to = state.to || '—';
  const hasBoth = Boolean(state.from && state.to);
  const price = hasBoth ? fares?.[state.from]?.[state.to] : null;

  return new EmbedBuilder()
    .setTitle('🚕 Fuvardíj lekérdezés')
    .setDescription(
      [
        `**Indulási zóna:** ${from}`,
        `**Érkezési zóna:** ${to}`,
        '',
        hasBoth && typeof price === 'number'
          ? `**Standard fuvardíj:** ${formatMoney(price)}`
          : 'Válassz két zónát a menükből, majd kérd le a standard árat vagy adj meg egyedi árat.',
      ].join('\n')
    )
    .setFooter({ text: 'SeeMTA v4 • Fix zónás díjazás' })
    .setTimestamp();
}

function buildAdminEmbed(state) {
  const from = state.from || '—';
  const to = state.to || '—';
  const hasBoth = Boolean(state.from && state.to);
  const currentPrice = hasBoth ? fares?.[state.from]?.[state.to] : null;

  return new EmbedBuilder()
    .setTitle('🛠️ Ár szerkesztő panel')
    .setDescription(
      [
        `**Indulási zóna:** ${from}`,
        `**Érkezési zóna:** ${to}`,
        '',
        hasBoth && typeof currentPrice === 'number'
          ? `**Jelenlegi ár:** ${formatMoney(currentPrice)}`
          : 'Válassz két zónát a menükből, majd kattints az ár beállítása gombra.',
      ].join('\n')
    )
    .addFields({
      name: 'Megjegyzés',
      value: 'A megadott ár azonos zónára is beállítható. Két külön zóna esetén oda-vissza irányban ugyanaz mentődik.',
    })
    .setFooter({ text: 'Csak adminok használhatják' })
    .setTimestamp();
}

function buildZoneMenus(prefix, userId, state) {
  const fromMenu = new StringSelectMenuBuilder()
    .setCustomId(`${prefix}_from_${userId}`)
    .setPlaceholder(state.from ? `Indulás: ${state.from}` : 'Válaszd ki az indulási zónát')
    .addOptions(
      zones.map((zone) => ({
        label: zone,
        value: zone,
        default: state.from === zone,
      }))
    );

  const toMenu = new StringSelectMenuBuilder()
    .setCustomId(`${prefix}_to_${userId}`)
    .setPlaceholder(state.to ? `Érkezés: ${state.to}` : 'Válaszd ki az érkezési zónát')
    .addOptions(
      zones.map((zone) => ({
        label: zone,
        value: zone,
        default: state.to === zone,
      }))
    );

  return [
    new ActionRowBuilder().addComponents(fromMenu),
    new ActionRowBuilder().addComponents(toMenu),
  ];
}

function buildUserComponents(userId, state) {
  const rows = buildZoneMenus('user', userId, state);
  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`user_quote_${userId}`)
        .setLabel('Standard ár lekérdezése')
        .setStyle(ButtonStyle.Success)
        .setDisabled(!(state.from && state.to)),
      new ButtonBuilder()
        .setCustomId(`user_custom_${userId}`)
        .setLabel('Egyedi ár megadása')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(!(state.from && state.to)),
      new ButtonBuilder()
        .setCustomId(`user_reset_${userId}`)
        .setLabel('Nullázás')
        .setStyle(ButtonStyle.Secondary)
    )
  );
  return rows;
}

function buildAdminComponents(userId, state) {
  const rows = buildZoneMenus('admin', userId, state);
  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`admin_edit_${userId}`)
        .setLabel('Ár beállítása')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(!(state.from && state.to)),
      new ButtonBuilder()
        .setCustomId(`admin_reset_${userId}`)
        .setLabel('Nullázás')
        .setStyle(ButtonStyle.Secondary)
    )
  );
  return rows;
}

async function ensurePersistentPanel(client) {
  const channel = await client.channels.fetch(PANEL_CHANNEL_ID);
  if (!channel || !channel.isTextBased()) {
    throw new Error('A PANEL_CHANNEL_ID nem egy elérhető szöveges csatorna.');
  }

  let panelMessage = null;

  if (panelState.messageId) {
    try {
      panelMessage = await channel.messages.fetch(panelState.messageId);
    } catch (error) {
      panelMessage = null;
    }
  }

  if (!panelMessage) {
    panelMessage = await channel.send({
      embeds: [buildPublicPanelEmbed()],
      components: buildPublicPanelComponents(),
    });

    panelState.messageId = panelMessage.id;
    panelState.channelId = channel.id;
    savePanelState(panelState);
    return;
  }

  await panelMessage.edit({
    embeds: [buildPublicPanelEmbed()],
    components: buildPublicPanelComponents(),
  });
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
  partials: [Partials.Channel],
});

client.once(Events.ClientReady, async () => {
  console.log(`${client.user.tag} elindult.`);
  try {
    await ensurePersistentPanel(client);
    console.log(`Fix panel ellenőrizve a csatornában: ${PANEL_CHANNEL_ID}`);
  } catch (error) {
    console.error('Nem sikerült létrehozni/frissíteni a fix panelt:', error);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isButton()) {
    if (interaction.customId === 'panel_open_user') {
      const state = { from: null, to: null };
      userSessions.set(interaction.user.id, state);

      await interaction.reply({
        embeds: [buildUserEmbed(state)],
        components: buildUserComponents(interaction.user.id, state),
        flags: 64,
      });
      return;
    }

    if (interaction.customId === 'panel_view_prices') {
      await interaction.reply({
        embeds: buildPriceListEmbeds(),
        flags: 64,
      });
      return;
    }

    if (interaction.customId === 'panel_open_admin') {
      if (!interaction.inGuild() || !hasAdminPermission(interaction.member)) {
        await interaction.reply({
          content: 'Ehhez admin jogosultság kell.',
          flags: 64,
        });
        return;
      }

      const state = { from: null, to: null };
      adminSessions.set(interaction.user.id, state);

      await interaction.reply({
        embeds: [buildAdminEmbed(state)],
        components: buildAdminComponents(interaction.user.id, state),
        flags: 64,
      });
      return;
    }

    const parts = interaction.customId.split('_');
    const scope = parts[0];
    const action = parts[1];
    const ownerId = parts[2];

    if (interaction.user.id !== ownerId) {
      await interaction.reply({
        content: 'Ezt a panelt csak az használhatja, aki megnyitotta.',
        flags: 64,
      });
      return;
    }

    if (scope === 'user') {
      const state = userSessions.get(ownerId);
      if (!state) {
        await interaction.reply({
          content: 'Ez a panel lejárt. Nyisd meg újra a fő üzenetből.',
          flags: 64,
        });
        return;
      }

      if (action === 'reset') {
        state.from = null;
        state.to = null;
        await interaction.update({
          embeds: [buildUserEmbed(state)],
          components: buildUserComponents(ownerId, state),
        });
        return;
      }

      if (action === 'quote') {
        if (!(state.from && state.to)) {
          await interaction.reply({
            content: 'Előbb válassz két zónát.',
            flags: 64,
          });
          return;
        }

        const price = fares?.[state.from]?.[state.to] ?? 0;
        await logFare(interaction, state.from, state.to, price, 'standard', price);

        await interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setTitle('✅ Standard fuvardíj')
              .setDescription(
                `**Honnan:** ${state.from}\n**Hová:** ${state.to}\n**Ár:** ${formatMoney(price)}`
              )
              .setFooter({ text: 'SeeMTA v4 • Zónás fix díjazás' })
              .setTimestamp(),
          ],
          flags: 64,
        });
        return;
      }

      if (action === 'custom') {
        if (!(state.from && state.to)) {
          await interaction.reply({
            content: 'Előbb válassz két zónát.',
            flags: 64,
          });
          return;
        }

        const standardPrice = fares?.[state.from]?.[state.to] ?? 0;
        const modal = new ModalBuilder()
          .setCustomId(`user_modal_${ownerId}`)
          .setTitle('Egyedi fuvardíj megadása');

        const priceInput = new TextInputBuilder()
          .setCustomId('price')
          .setLabel(`${state.from} → ${state.to} egyedi ára`)
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('Példa: 7200')
          .setRequired(true)
          .setValue(String(standardPrice));

        modal.addComponents(new ActionRowBuilder().addComponents(priceInput));
        await interaction.showModal(modal);
        return;
      }
    }

    if (scope === 'admin') {
      if (!interaction.inGuild() || !hasAdminPermission(interaction.member)) {
        await interaction.reply({
          content: 'Ehhez admin jogosultság kell.',
          flags: 64,
        });
        return;
      }

      const state = adminSessions.get(ownerId);
      if (!state) {
        await interaction.reply({
          content: 'Ez a panel lejárt. Nyisd meg újra a fő üzenetből.',
          flags: 64,
        });
        return;
      }

      if (action === 'reset') {
        state.from = null;
        state.to = null;
        await interaction.update({
          embeds: [buildAdminEmbed(state)],
          components: buildAdminComponents(ownerId, state),
        });
        return;
      }

      if (action === 'edit') {
        if (!(state.from && state.to)) {
          await interaction.reply({
            content: 'Előbb válassz két zónát.',
            flags: 64,
          });
          return;
        }

        const currentPrice = fares?.[state.from]?.[state.to] ?? 0;
        const modal = new ModalBuilder()
          .setCustomId(`admin_modal_${ownerId}`)
          .setTitle('Fuvardíj módosítása');

        const priceInput = new TextInputBuilder()
          .setCustomId('price')
          .setLabel(`${state.from} ↔ ${state.to} új ára`)
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('Példa: 6500')
          .setRequired(true)
          .setValue(String(currentPrice));

        modal.addComponents(new ActionRowBuilder().addComponents(priceInput));
        await interaction.showModal(modal);
        return;
      }
    }
  }

  if (interaction.isStringSelectMenu()) {
    const parts = interaction.customId.split('_');
    const scope = parts[0];
    const action = parts[1];
    const ownerId = parts[2];

    if (interaction.user.id !== ownerId) {
      await interaction.reply({
        content: 'Ezt a panelt csak az használhatja, aki megnyitotta.',
        flags: 64,
      });
      return;
    }

    const state = scope === 'user' ? userSessions.get(ownerId) : adminSessions.get(ownerId);

    if (!state) {
      await interaction.reply({
        content: 'Ez a panel lejárt. Nyisd meg újra a fő üzenetből.',
        flags: 64,
      });
      return;
    }

    const value = interaction.values[0];
    if (action === 'from') state.from = value;
    if (action === 'to') state.to = value;

    await interaction.update({
      embeds: [scope === 'user' ? buildUserEmbed(state) : buildAdminEmbed(state)],
      components: scope === 'user' ? buildUserComponents(ownerId, state) : buildAdminComponents(ownerId, state),
    });
    return;
  }

  if (interaction.isModalSubmit()) {
    const parts = interaction.customId.split('_');

    if (parts[0] === 'user' && parts[1] === 'modal') {
      const ownerId = parts[2];

      if (interaction.user.id !== ownerId) {
        await interaction.reply({
          content: 'Ezt a panelt csak a létrehozó használhatja.',
          flags: 64,
        });
        return;
      }

      const state = userSessions.get(ownerId);
      if (!state || !(state.from && state.to)) {
        await interaction.reply({
          content: 'A kalkulátor állapota lejárt. Nyisd meg újra a fő panelből.',
          flags: 64,
        });
        return;
      }

      const raw = interaction.fields.getTextInputValue('price').trim().replace(/\s+/g, '').replace(',', '.');
      const customPrice = Number(raw);

      if (!Number.isFinite(customPrice) || customPrice < 0) {
        await interaction.reply({
          content: 'Az ár csak 0 vagy pozitív szám lehet.',
          flags: 64,
        });
        return;
      }

      const standardPrice = fares?.[state.from]?.[state.to] ?? 0;
      await logFare(interaction, state.from, state.to, customPrice, 'custom', standardPrice);

      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setTitle('✅ Egyedi fuvardíj')
            .setDescription(
              `**Honnan:** ${state.from}\n**Hová:** ${state.to}\n**Beírt egyedi ár:** ${formatMoney(customPrice)}\n**Standard ár:** ${formatMoney(standardPrice)}`
            )
            .setFooter({ text: 'Ez a lekérés nem írta át az alap ártáblát.' })
            .setTimestamp(),
        ],
        flags: 64,
      });
      return;
    }

    if (parts[0] !== 'admin' || parts[1] !== 'modal') return;

    const ownerId = parts[2];

    if (interaction.user.id !== ownerId) {
      await interaction.reply({
        content: 'Ezt a panelt csak a létrehozó használhatja.',
        flags: 64,
      });
      return;
    }

    if (!interaction.inGuild() || !hasAdminPermission(interaction.member)) {
      await interaction.reply({
        content: 'Ehhez admin jogosultság kell.',
        flags: 64,
      });
      return;
    }

    const state = adminSessions.get(ownerId);
    if (!state || !(state.from && state.to)) {
      await interaction.reply({
        content: 'A szerkesztő állapota lejárt. Nyisd meg újra az admin panelt.',
        flags: 64,
      });
      return;
    }

    const raw = interaction.fields.getTextInputValue('price').trim().replace(/\s+/g, '').replace(',', '.');
    const price = Number(raw);

    if (!Number.isFinite(price) || price < 0) {
      await interaction.reply({
        content: 'Az ár csak 0 vagy pozitív szám lehet.',
        flags: 64,
      });
      return;
    }

    fares[state.from][state.to] = price;
    if (state.from !== state.to) {
      fares[state.to][state.from] = price;
    }
    saveFares(fares);

    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle('✅ Fuvardíj frissítve')
          .setDescription(
            `**Útvonal:** ${state.from} ↔ ${state.to}\n**Új ár:** ${formatMoney(price)}`
          )
          .setFooter({ text: 'A módosítás mentve lett a fares.json fájlba.' })
          .setTimestamp(),
      ],
      flags: 64,
    });
  }
});

client.login(TOKEN).catch((error) => {
  console.error('Indítási hiba:', error);
  process.exit(1);
});
