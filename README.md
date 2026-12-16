# Ćwiczymy angielski

Aplikacja do ćwiczenia angielskiego dla kursantów: fiszki, quizy, pisanie słówek, zdania z lukami, tłumaczenie, słuchanie i czytanie.

- Strona działa na GitHub Pages, a materiały i wyniki są zapisywane w Firebase (Firestore).
- Kursanci wchodzą, podając tylko imię. Mogą też zalogować się kontem Google, żeby mieć postępy na każdym urządzeniu.
- Nauczycielka loguje się kontem Google i zarządza zestawami w „Panelu nauczyciela”.

## Pliki

- `index.html`, `style.css`, `app.js` to sama aplikacja.
- `speak.js` to moduł „Mów śmiało” (zakładka obok „Materiałów”): ćwiczenia mówienia z drabiną odwagi. Profil kursanta zapisuje się w `users/{uid}`, a każde ćwiczenie w `users/{uid}/sessions`. Nauczycielka widzi podsumowanie w „Panelu nauczyciela”.
- `topics.js` to edytor tematów „Mów śmiało” w „Panelu nauczyciela” (przycisk „Tematy i pytania do ćwiczeń”). Tematy są w kolekcji `speakItems`. Przy pierwszym otwarciu edytor wczytuje do bazy gotowe listy z `speak.js`. Jeśli na jakimś poziomie nie ma żadnego włączonego tematu, kursanci widzą gotową listę.
- `config.js` zawiera ustawienia połączenia z projektem Firebase.
- `firestore.rules` zawiera zasady bezpieczeństwa bazy. Wkleja się je w konsoli Firebase: Firestore Database → Rules → Publish. Po każdej zmianie tego pliku trzeba je wkleić ponownie, bo bez nowych zasad „Mów śmiało” nie zapisze postępów.
