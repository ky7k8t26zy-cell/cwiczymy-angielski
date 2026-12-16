# Ćwiczymy angielski

Aplikacja do ćwiczenia angielskiego dla kursantów: fiszki, quizy, pisanie słówek, zdania z lukami, tłumaczenie, słuchanie i czytanie.

- Strona działa na GitHub Pages, a materiały i wyniki są zapisywane w Firebase (Firestore).
- Kursanci wchodzą, podając tylko imię. Mogą też zalogować się kontem Google, żeby mieć postępy na każdym urządzeniu.
- Nauczycielka loguje się kontem Google i zarządza zestawami w „Panelu nauczyciela”.

## Pliki

- `index.html`, `style.css`, `app.js` to sama aplikacja.
- `config.js` zawiera ustawienia połączenia z projektem Firebase.
- `firestore.rules` zawiera zasady bezpieczeństwa bazy. Wkleja się je w konsoli Firebase: Firestore Database → Rules → Publish.
