/* Loan Breakdown settings for Google Drive sync (optional).
   googleClientId: the same OAuth Web client as Follow Up Cust and VSO Order ("Follow Up Cust Web", Google Cloud project
   follow-up-cust). All the apps live on https://mohdridzuan87.github.io, which is the allowed origin. Not a secret.
   tokenServer: the same Cloudflare Worker (permanent key / refresh token). Empty = reconnect every hour.
   driveFolderName: the one shared folder for every app's data (Wan 8-9 Dec 2026). */
window.BD_CONFIG = {
  googleClientId: "257910466877-hrdm7uu70uskqnamkk3232gbefpvi92m.apps.googleusercontent.com",
  driveFileName: "Data Payment Breakdown",
  driveFolderName: "SA Hub Data",
  tokenServer: "https://fuc-token.mohdridzuanjasni.workers.dev"
};
