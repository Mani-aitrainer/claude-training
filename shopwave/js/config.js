// ShopWave runtime config.
// infra/setup-aws.sh fills in region and identityPoolId for you.
// If identityPoolId is empty, the logger runs in LOCAL mode (browser console + log panel only).
window.SHOPWAVE_CONFIG = {
  appName: "shopwave",
  appVersion: "1.0.0",
  region: "ap-southeast-2",
  identityPoolId: "ap-southeast-2:bdf59a06-76f6-42a8-9cd7-2e80bb89cd25",
  logGroupName: "shopwave-web",
  flushIntervalMs: 5000,
  maxBatchSize: 20,
  echoToConsole: true
};
