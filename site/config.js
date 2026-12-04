// Netlify rewrites /data/*.json to the current GitHub snapshots via site/_redirects.
// Local preview reads site/data. Data commits need no Netlify redeploy.
window.MATCHDAY_CONFIG = {
  dataBase: './data/',
  repository: 'https://github.com/kongkongzhang03-svg/matchday-sporttery'
};
