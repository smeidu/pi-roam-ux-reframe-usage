# UX-reframe · Usage

See how much of your **Claude Pro/Max**, **OpenAI Codex**, **xAI Grok**, **OpenRouter** or **Radius** allowance you’ve used without leaving a Pi Roam thread. Hover, focus or tap the meter for reset times in your local time zone. The bars show how much is **used**. Tap, hover or focus one for the percentage and reset time.

**[Pi Roam Reframed](https://roam-reframed.smeidu.com/)** · [Preview the usage meters](https://roam-reframed.smeidu.com/#usage) · [Install](#install)

Part of the [UX-reframe collection](https://github.com/search?q=user%3Asmeidu+topic%3Api-roam-ux-reframe&type=repositories). Works with stock Pi Roam. No theme plugin required.

[![Sample OpenAI Codex meters in a thread show 36% used over five hours and 68% for the week. The Radius allowance on Home shows 42% used.](https://raw.githubusercontent.com/smeidu/pi-roam-ux-reframe-stack/c62032456bce1213c1f6ce51eeaa658cdb04d316/docs/screenshots/usage.webp)][usage]

[usage]: https://raw.githubusercontent.com/smeidu/pi-roam-ux-reframe-stack/c62032456bce1213c1f6ce51eeaa658cdb04d316/docs/screenshots/usage.webp

*Sample data: OpenAI Codex in a thread and the monthly Radius allowance on Home. Select the screenshot to enlarge it.*

## Install

As the Pi owner, open **Plugins → Add plugin**, enter this Git source, review it and apply the change:

```text
git:github.com/smeidu/pi-roam-ux-reframe-usage@main
```

For a fixed release use `git:github.com/smeidu/pi-roam-ux-reframe-usage@v0.4.1`. Tested with Pi Roam 1.12.0. Plugin ID: `smeidu.reframe.usage`. Distributed through GitHub, not npm.

1. In **Preferences → Appearance**, turn on **UX-reframe · Usage**. It starts off. If you have an older theme with a built-in meter, turn that meter off to avoid duplicates.
2. Select a supported provider in an existing thread. A successful reading replaces the footer’s dollar figure, except with OpenRouter, where the thread’s cost stays visible. Turn off the switch to restore it.
3. For Grok, choose **xAI → Sign in with SuperGrok or X Premium** in Pi, then select an xAI model. The Grok meter shows subscription credits used, not prepaid funds or on-demand charges. Some plans may not report a credit percentage.
4. For Claude, use Pi’s built-in **Anthropic (Claude Pro/Max)** login, not an API key. The meter follows the selected provider, not the model name. A Claude model served through Radius shows Radius usage.
5. For OpenRouter, sign in or add an API key in Pi. You see the spending limit closest to blocking requests and the account balance. Keys that may not read the balance show only the limit. With neither, the meter shows the key’s spending this month (UTC).

| Provider | What you see | Data source |
| --- | --- | --- |
| Claude Pro/Max | Five-hour and weekly account limits, when reported. Excludes model-specific limits and paid extra usage. | `api.anthropic.com/api/oauth/usage` |
| xAI Grok | Subscription credit percentage and billing reset when supplied | `cli-chat-proxy.grok.com/v1/billing?format=credits` |
| OpenRouter | Percentage of the active spending limit, its reset, and the account balance in USD | `openrouter.ai/api/v1/key` and `openrouter.ai/api/v1/credits` (documented) |
| OpenAI Codex | Five-hour and/or weekly limits | `chatgpt.com/backend-api/wham/usage` |
| Radius | Monthly seat usage. Home → Radius also shows USD used, allowance and renewal. | Pi’s configured Radius membership API. Requires management access and an active seat with an explicit USD allowance. |

Claude, Grok and Codex use unofficial endpoints. They may change, rate-limit requests or reject a sign-in. Those three need a subscription sign-in, not an API key. Custom gateways aren’t supported. Without a usable reading the space stays empty. Pi’s server log then has a `usage:` line with the reason, such as `HTTP 429`. Home uses the signed-in Radius row; if Pi changes that markup the Home meter may not appear.

## Privacy and access

Only the Pi owner can request readings. These are the accounts connected to Pi. For Claude, Grok, Codex and OpenRouter Pi’s server uses the selected provider’s sign-in, only for a provider chosen in a thread you open. It sends the token or key only to the corresponding provider over HTTPS, without following redirects. Radius uses the server’s existing sign-in. No conversation text is sent. The browser receives usage numbers and reset times, not credentials or raw provider responses.

All threads and pages share one reading per account. While a page shows the meter, each provider is asked at most every five minutes, or at a reported reset. After a failure the plugin waits longer each time, up to an hour, or as long as the provider asks. Until then the last figures stay for up to three hours, never past their reset, and the details say how old they are. Readings are kept in memory only. There is no usage history or telemetry.

## Development

Use Node.js 26.15.1 or later. Run `npm ci`, `npm run check` and `npm test`. Tests use simulated quota data and an isolated Pi Roam browser, not live subscriptions.

## Feedback

What works well for you, and what gets in the way? Send me feedback on [X (@smeidu)](https://x.com/smeidu) or by email at [markus@smeidu.com](mailto:markus@smeidu.com).

— Markus Schmeiduch

## License

UX work: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · Plugin code: [MIT](LICENSE)

CC BY 4.0 covers my UX research and design work on [Pi Roam Reframed](https://roam-reframed.smeidu.com/). The artwork shipped with this plugin is also available under MIT.
