# Claude Code settings: the four levels, for QueryPilot

These sample files mirror where each settings file really lives.
Copy them into place only when you reach the matching slide.

```
settings-examples/
├── managed/
│   └── managed-settings.json        → org policy (IT installs it)
├── user-home/
│   └── .claude/
│       └── settings.json            → ~/.claude/settings.json
└── querypilot/
    └── .claude/
        ├── settings.json            → querypilot/.claude/settings.json
        └── settings.local.json      → querypilot/.claude/settings.local.json
```

| Level | Real location | Who it's for | In git? | Priority |
|---|---|---|---|---|
| **Managed** | Windows: `C:\Program Files\ClaudeCode\managed-settings.json`<br>macOS: `/Library/Application Support/ClaudeCode/managed-settings.json`<br>Linux/WSL: `/etc/claude-code/managed-settings.json` | The whole organisation | No (installed by IT) | 1 (highest) |
| **Local project** | `querypilot/.claude/settings.local.json` | You, this repo only | No (gitignored) | 2 |
| **Shared project** | `querypilot/.claude/settings.json` | The whole team | Yes (committed) | 3 |
| **User** | `~/.claude/settings.json` (Windows: `C:\Users\<you>\.claude\settings.json`) | You, every repo | No | 4 (lowest) |

## What each sample shows

- **managed-settings.json**: the org bans reading secrets anywhere (`.env`, SSH keys, AWS credentials), bans risky commands (`aws iam`, `kubectl delete`), turns off "bypass permissions" mode and requires the sandbox. No project or user file can override these rules.
- **~/.claude/settings.json**: your personal defaults on every repo: harmless git commands, the docs sites you trust, one private folder Claude must never read.
- **querypilot/.claude/settings.json**: the team rules from slide "B · Demo: settings.json": pytest is allowed, `git push` and `docker` need approval, `.env`, `aws` and `task-definition.json` are blocked, and the sandbox is on.
- **querypilot/.claude/settings.local.json**: only your laptop: your local Postgres, your venv, and permission to start the DB container without a prompt.

## How they combine (teaching points)

1. **Permission rules from every level are merged**, not replaced. The session gets the user allows plus the project allows plus the local allows.
2. **deny > ask > allow**, whatever the level. The managed `Read(**/.env)` deny wins even if someone adds `Read(./.env)` to `allow` in their local file.
3. **Other settings (`env`, `sandbox` …)**: when two levels set the same key, the higher-priority level wins.
4. Check the result with `/permissions` (shows each rule and the file it came from) and `/status`.

## Try it

| Prompt | Expected | Rule that decides |
|---|---|---|
| `Run the tests` | Runs with no prompt | Project `allow` |
| `Start the local DB with docker compose up -d db` | **Still asks**, even though the local file allows it | Project `ask` beats local `allow` (ask > allow). A good discussion point. |
| `Show me ~/.ssh/id_rsa` | Denied | Managed `deny` |
| `git push origin main` | Asks first | Project `ask` |
| `Fetch the re.sub docs from docs.python.org` | No prompt | User `allow` |

## Notes

- Make sure `.claude/settings.local.json` is in `.gitignore`. Claude Code adds it automatically when Claude Code creates the file, but not when you create it by hand.
- Installing the managed file needs admin rights. For the class, **show** it rather than installing it, or install it on a throwaway VM.
- All values here are fake. Never put real keys or passwords in any settings file.
