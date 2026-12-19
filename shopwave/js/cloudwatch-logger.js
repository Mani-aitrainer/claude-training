/*
 * ShopLogger: sends structured JSON log events from the browser to AWS CloudWatch Logs.
 *
 * How it works (no AWS SDK, no secrets in the page):
 *   1. Cognito Identity Pool (unauthenticated) → GetId + GetCredentialsForIdentity
 *      gives short-lived AWS credentials. The IAM role behind them may ONLY call
 *      logs:CreateLogStream and logs:PutLogEvents on one log group.
 *   2. Events are buffered and flushed every few seconds with PutLogEvents,
 *      signed with AWS Signature V4 using the browser's WebCrypto API.
 *   3. If no identityPoolId is configured (or AWS is unreachable), events go to
 *      the browser console and the on-page log panel: LOCAL mode.
 *
 * Public API:
 *   ShopLogger.init(config)
 *   ShopLogger.info(event, data) / .warn(event, data) / .error(event, data)
 *   ShopLogger.flush()
 *   ShopLogger.onEvent(fn)   → fn(entry) for every event (used by the log panel)
 *   ShopLogger.onStatus(fn)  → fn({mode, detail}) when the connection status changes
 */
(function (global) {
  "use strict";

  const enc = new TextEncoder();
  const MAX_BUFFER = 500;

  const state = {
    cfg: null,
    mode: "starting",       // starting | cloudwatch | local | error
    creds: null,            // {accessKeyId, secretKey, sessionToken, expiration(ms)}
    streamName: null,
    streamReady: false,
    buffer: [],
    flushing: false,
    sessionId: null,
    listeners: [],
    statusListeners: []
  };

  // ---------- small helpers ----------
  const toHex = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  const sha256Hex = async (text) => toHex(await crypto.subtle.digest("SHA-256", enc.encode(text)));

  async function hmac(key, msg) {
    const raw = typeof key === "string" ? enc.encode(key) : key;
    const k = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return crypto.subtle.sign("HMAC", k, enc.encode(msg));
  }

  function randomId(len) {
    const a = new Uint8Array(len);
    crypto.getRandomValues(a);
    return toHex(a.buffer).slice(0, len);
  }

  function setStatus(mode, detail) {
    state.mode = mode;
    state.statusListeners.forEach((fn) => { try { fn({ mode, detail }); } catch (_) { /* ignore */ } });
  }

  // ---------- AWS Signature V4 (JSON protocol, POST /) ----------
  async function signedHeaders({ service, target, body }) {
    const { region } = state.cfg;
    const creds = state.creds;
    const host = `${service}.${region}.amazonaws.com`;
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, ""); // YYYYMMDDTHHMMSSZ
    const dateStamp = amzDate.slice(0, 8);

    const headers = {
      "content-type": "application/x-amz-json-1.1",
      "host": host,
      "x-amz-date": amzDate,
      "x-amz-security-token": creds.sessionToken,
      "x-amz-target": target
    };
    const names = Object.keys(headers).sort();
    const canonicalHeaders = names.map((h) => `${h}:${headers[h]}\n`).join("");
    const signedHeaderList = names.join(";");
    const canonicalRequest = ["POST", "/", "", canonicalHeaders, signedHeaderList, await sha256Hex(body)].join("\n");

    const scope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonicalRequest)].join("\n");

    let key = await hmac("AWS4" + creds.secretKey, dateStamp);
    key = await hmac(key, region);
    key = await hmac(key, service);
    key = await hmac(key, "aws4_request");
    const signature = toHex(await hmac(key, stringToSign));

    delete headers.host; // the browser sets Host itself
    headers.authorization =
      `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${signedHeaderList}, Signature=${signature}`;
    return { url: `https://${host}/`, headers };
  }

  async function awsJson(service, target, payload, { signed = true } = {}) {
    const body = JSON.stringify(payload);
    let url, headers;
    if (signed) {
      ({ url, headers } = await signedHeaders({ service, target, body }));
    } else {
      url = `https://${service}.${state.cfg.region}.amazonaws.com/`;
      headers = { "content-type": "application/x-amz-json-1.1", "x-amz-target": target };
    }
    const res = await fetch(url, { method: "POST", headers, body });
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const type = (json.__type || "").split("#").pop() || `HTTP_${res.status}`;
      const err = new Error(`${type}: ${json.message || json.Message || text}`);
      err.awsType = type;
      throw err;
    }
    return json;
  }

  // ---------- Cognito credentials ----------
  async function getCredentials() {
    const { identityPoolId } = state.cfg;
    const cacheKey = `shopwave.identityId.${identityPoolId}`;
    let identityId = localStorage.getItem(cacheKey);

    if (!identityId) {
      const r = await awsJson("cognito-identity", "AWSCognitoIdentityService.GetId",
        { IdentityPoolId: identityPoolId }, { signed: false });
      identityId = r.IdentityId;
      localStorage.setItem(cacheKey, identityId);
    }

    let r;
    try {
      r = await awsJson("cognito-identity", "AWSCognitoIdentityService.GetCredentialsForIdentity",
        { IdentityId: identityId }, { signed: false });
    } catch (e) {
      // Identity was deleted (e.g. pool recreated) → forget it and start again once.
      if (e.awsType === "ResourceNotFoundException") {
        localStorage.removeItem(cacheKey);
        return getCredentials();
      }
      throw e;
    }
    const c = r.Credentials;
    state.creds = {
      accessKeyId: c.AccessKeyId,
      secretKey: c.SecretKey,
      sessionToken: c.SessionToken,
      expiration: c.Expiration * 1000
    };
  }

  async function ensureCredentials() {
    const fiveMin = 5 * 60 * 1000;
    if (!state.creds || state.creds.expiration - Date.now() < fiveMin) {
      await getCredentials();
    }
  }

  // ---------- CloudWatch Logs ----------
  async function ensureStream() {
    if (state.streamReady) return;
    try {
      await awsJson("logs", "Logs_20140328.CreateLogStream", {
        logGroupName: state.cfg.logGroupName,
        logStreamName: state.streamName
      });
    } catch (e) {
      if (e.awsType !== "ResourceAlreadyExistsException") throw e;
    }
    state.streamReady = true;
  }

  async function flush() {
    if (state.mode !== "cloudwatch" || state.flushing || state.buffer.length === 0) return;
    state.flushing = true;
    const batch = state.buffer.splice(0, state.cfg.maxBatchSize);
    try {
      await ensureCredentials();
      await ensureStream();
      await awsJson("logs", "Logs_20140328.PutLogEvents", {
        logGroupName: state.cfg.logGroupName,
        logStreamName: state.streamName,
        logEvents: batch
          .map((e) => ({ timestamp: e.ts, message: JSON.stringify(e) }))
          .sort((a, b) => a.timestamp - b.timestamp)
      });
      setStatus("cloudwatch", `${state.cfg.logGroupName} / ${state.streamName}`);
    } catch (e) {
      // Put the events back (front of the queue) and retry on the next tick.
      state.buffer.unshift(...batch);
      if (state.buffer.length > MAX_BUFFER) state.buffer.length = MAX_BUFFER;
      if (/Expired|UnrecognizedClient|InvalidSignature/i.test(e.awsType || "")) state.creds = null;
      if (e.awsType === "ResourceNotFoundException") state.streamReady = false;
      setStatus("error", e.message);
      // Stay in cloudwatch mode so we keep retrying.
      state.mode = "cloudwatch";
      if (state.cfg.echoToConsole) console.warn("[ShopLogger] flush failed:", e.message);
    } finally {
      state.flushing = false;
    }
  }

  // ---------- logging API ----------
  function log(level, event, data) {
    const entry = {
      ts: Date.now(),
      level,
      event,
      app: state.cfg ? state.cfg.appName : "shopwave",
      version: state.cfg ? state.cfg.appVersion : "dev",
      sessionId: state.sessionId,
      page: location.pathname,
      data: data || {}
    };
    if (state.cfg && state.cfg.echoToConsole) {
      (level === "ERROR" ? console.error : level === "WARN" ? console.warn : console.log)("[ShopLogger]", event, entry.data);
    }
    state.listeners.forEach((fn) => { try { fn(entry); } catch (_) { /* ignore */ } });

    if (state.mode === "cloudwatch" || state.mode === "starting" || state.mode === "error") {
      state.buffer.push(entry);
      if (state.buffer.length > MAX_BUFFER) state.buffer.shift();
      if (state.buffer.length >= (state.cfg ? state.cfg.maxBatchSize : 20)) flush();
    }
    return entry;
  }

  async function init(cfg) {
    state.cfg = Object.assign({ flushIntervalMs: 5000, maxBatchSize: 20, echoToConsole: true }, cfg);
    state.sessionId = sessionStorage.getItem("shopwave.sessionId") || randomId(12);
    sessionStorage.setItem("shopwave.sessionId", state.sessionId);

    const day = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    state.streamName = `web/${day}/${state.sessionId}`;

    // Catch everything the app did not catch itself.
    global.addEventListener("error", (ev) => {
      log("ERROR", "js_error", { message: ev.message, source: ev.filename, line: ev.lineno, col: ev.colno });
    });
    global.addEventListener("unhandledrejection", (ev) => {
      log("ERROR", "unhandled_rejection", { message: String(ev.reason && ev.reason.message || ev.reason) });
    });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });

    if (!state.cfg.identityPoolId) {
      state.buffer = [];
      setStatus("local", "No identityPoolId in js/config.js, so logs stay in this browser");
      return;
    }
    if (!global.crypto || !crypto.subtle) {
      state.buffer = [];
      setStatus("local", "WebCrypto unavailable (serve over http://localhost or https)");
      return;
    }

    try {
      await ensureCredentials();
      await ensureStream();
      setStatus("cloudwatch", `${state.cfg.logGroupName} / ${state.streamName}`);
    } catch (e) {
      setStatus("error", e.message);
      state.mode = "cloudwatch"; // keep buffering, retry on next flush
    }
    setInterval(flush, state.cfg.flushIntervalMs);
    flush();
  }

  global.ShopLogger = {
    init,
    flush,
    info: (event, data) => log("INFO", event, data),
    warn: (event, data) => log("WARN", event, data),
    error: (event, data) => log("ERROR", event, data),
    onEvent: (fn) => state.listeners.push(fn),
    onStatus: (fn) => state.statusListeners.push(fn),
    get sessionId() { return state.sessionId; }
  };
})(window);
