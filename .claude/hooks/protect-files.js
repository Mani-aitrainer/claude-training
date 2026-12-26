// PreToolUse hook: blocks edits to js/config.js and .env files.
// Exit 0 = allow, exit 2 = block (stderr is shown to Claude as the reason).

const path = require('path');

// Committed templates hold no secrets, so they stay editable.
const ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template']);

function blockReason(filePath) {
  // Normalise Windows separators and any ../ segments; compare case-insensitively.
  const normalised = path.posix
    .normalize(filePath.replace(/\\/g, '/'))
    .toLowerCase();
  const name = path.posix.basename(normalised);

  if (/(^|\/)js\/config\.js$/.test(normalised)) {
    return 'js/config.js is protected';
  }
  if ((name === '.env' || name.startsWith('.env.')) && !ENV_TEMPLATES.has(name)) {
    return '.env files are protected';
  }
  return null;
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  let filePath;
  try {
    filePath = JSON.parse(input)?.tool_input?.file_path;
  } catch (err) {
    // Fail closed: any exit code other than 2 would let the edit through.
    console.error(`Blocked: protect-files hook could not parse its input (${err.message}).`);
    process.exitCode = 2;
    return;
  }

  const reason = typeof filePath === 'string' ? blockReason(filePath) : null;
  if (reason) {
    console.error(`Blocked: ${reason} (${filePath}). Ask the user to make this change manually.`);
    process.exitCode = 2;
  }
});
