# Cosa guardo stasera

Web app (installabile sul telefono) che aiuta a scegliere un film o una serie da vedere:
una videoteca dei titoli già visti, cinque domande veloci e cinque consigli presi dalle
piattaforme in abbonamento in Italia (Netflix, Disney+, Prime Video solo titoli inclusi, discovery+).

- Sito statico su GitHub Pages: `index.html`, `style.css`, `app.js`, `config.js`, `sw.js`.
- Accesso e dati: Supabase, progetto LEI (stesso account di Lei). Tabella `stream_marks`
  (`supabase/migrations`).
- Catalogo, locandine e disponibilità: TMDB, tramite la funzione `supabase/functions/stasera-tmdb`.
  La chiave TMDB sta nel segreto `TMDB_TOKEN` della funzione, mai nel sito.

Dati forniti da TMDB. Questa app usa l'API di TMDB ma non è approvata né certificata da TMDB.
