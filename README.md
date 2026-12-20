# 🎄 Giochi di Natale – sale di gioco con codice

Giochi inclusi: **Tombola**, **Quiz di Natale**, **Tris**, **Forza 4**.
Chi crea la sala riceve un codice di 4 lettere; gli altri entrano dal telefono con quel codice (o dal link condiviso con il tasto 📤).

Non servono librerie da installare: basta **Node.js** (versione 18 o superiore, da https://nodejs.org).

## Opzione A – Solo in casa, stessa Wi-Fi (più semplice)
1. Installa Node.js sul PC.
2. Apri il terminale nella cartella del progetto e scrivi: `node server.js`
3. Il terminale mostra un indirizzo tipo `http://192.168.1.20:3000`: aprilo dai telefoni collegati alla stessa Wi-Fi.
4. Se non si collegano, consenti Node.js nel firewall di Windows quando richiesto.

## Opzione B – Online (anche con parenti lontani)
1. Crea un account su github.com e carica questa cartella in un nuovo repository.
2. Su render.com: **New → Web Service** → collega il repository.
3. Impostazioni: Runtime **Node**, Build Command vuoto (o `npm install`), Start Command `node server.js`, piano **Free**.
4. A fine deploy ottieni un indirizzo `https://nome.onrender.com`: condividilo con la famiglia.
Nota: nel piano gratuito il servizio va in standby dopo un po' di inattività; apri il link 1–2 minuti prima di iniziare.

## Personalizzazione
- **Domande del quiz:** modifica `questions.json` (anche con domande sulla vostra famiglia!). Formato:
  `{"q":"Domanda","options":["A","B","C","D"],"answer":1}` – `answer` è la posizione della risposta giusta, partendo da 0.
- **Tempi, numero domande, max giocatori:** costanti all'inizio di `server.js`.
- **Aspetto:** colori nella sezione `:root` di `public/index.html`.

## Come funziona (in breve)
- `server.js` tiene in memoria le sale e decide tutto (estrazioni, punteggi, turni): nessuno può barare dal telefono.
- `public/index.html` è l'unica pagina: mostra lo stato ricevuto dal server.
- Se qualcuno ricarica la pagina, rientra da solo nella sala. Se l'host sparisce per 15 secondi, il comando passa a un altro giocatore.
- Le sale vuote vengono eliminate dopo 30 minuti.
