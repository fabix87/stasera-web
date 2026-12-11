/* Collegamento all'archivio online (Supabase, progetto LEI: stesso account di Lei).
   La chiave "publishable" è fatta per stare nel browser: i dati sono protetti
   dalle regole del database. La chiave TMDB NON va qui: sta su Supabase. */
window.STASERA_CONFIG = {
  supabase: {
    url: "https://icenqkbmbebesiwnxjux.supabase.co",
    key: "sb_publishable_pLvxTun18qWUvQOgTNWudA_cCJqVeVO"
  },
  fn: "stasera-tmdb"
};
