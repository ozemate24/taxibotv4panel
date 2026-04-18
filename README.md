# SeeMTA Discord taxi bot - fix csatornapanellel

Ez a verzió nem használ parancsokat a normál használathoz.

## Működés

- a bot induláskor egy kijelölt csatornába kirak vagy frissít egy fix panelüzenetet
- a felhasználók a **Kalkulátor megnyitása** gombra kattintanak
- a zónaválasztás és a díjlekérdezés egy privát panelen történik
- a felhasználó kérhet **standard árat** vagy adhat meg **egyedi árat**
- az adminok ugyaninnen megnyithatják az **Árak szerkesztése** panelt
- a **Teljes árlista** gomb megmutatja az összes aktuális árat

## Fontos előny

Ehhez a verzióhoz nem kell Message Content Intent, mert nincs üzenet-alapú parancs.

## Szükséges .env

```env
DISCORD_TOKEN=ide_a_bot_token
PANEL_CHANNEL_ID=ide_a_csatorna_id
LOG_CHANNEL_ID=ide_a_log_csatorna_id
```

## Csatorna ID lekérése

Discordban kapcsold be a Developer Mode-ot, majd jobb klikk a csatornán -> ID másolása.

## Indítás

```bash
npm install
npm start
```

## Funkciók

- Kalkulátor megnyitása
- Teljes árlista
- Árak szerkesztése
- Standard ár lekérdezése
- Egyedi ár megadása
- Logolás külön csatornába

## Tárolás

Az árak a `fares.json` fájlba mentődnek.
Railwayen a Volume mount path automatikusan használva lesz, ha elérhető.
