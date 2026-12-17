# Ćwiczymy angielski

Aplikacja do ćwiczenia angielskiego dla kursantów: fiszki, quizy, pisanie słówek, zdania z lukami, tłumaczenie, słuchanie i czytanie.

- Strona działa na GitHub Pages, a materiały i wyniki są zapisywane w Firebase (Firestore).
- Kursanci wchodzą, podając tylko imię. Mogą też zalogować się kontem Google, żeby mieć postępy na każdym urządzeniu.
- Nauczycielka loguje się kontem Google i zarządza zestawami w „Panelu nauczyciela”.

## Pliki

- `index.html`, `style.css`, `app.js` to sama aplikacja.
- `speak.js` to moduł „Mów śmiało” (zakładka obok „Materiałów”): ćwiczenia mówienia z drabiną odwagi. Profil kursanta zapisuje się w `users/{uid}`, a każde ćwiczenie w `users/{uid}/sessions`. Nauczycielka widzi podsumowanie w „Panelu nauczyciela”.
- `phrasal.js` to moduł „Mission Phrasal Verbs”: 6 misji, 96 phrasal verbs, a w każdej misji nauka, quiz ABCD, zdania z lukami i dopasowywanie. Treści są w `data/phrasal-verbs.json` (bez zmian w Firestore ani w zasadach). Wyniki zapisują się razem z innymi w `results/{uid}`, pod kluczami `pv-1` … `pv-6`.
- `config.js` zawiera ustawienia połączenia z projektem Firebase.
- `firestore.rules` zawiera zasady bezpieczeństwa bazy. Wkleja się je w konsoli Firebase: Firestore Database → Rules → Publish. Po każdej zmianie tego pliku trzeba je wkleić ponownie, bo bez nowych zasad „Mów śmiało” nie zapisze postępów.
