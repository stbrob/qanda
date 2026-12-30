# Third-party code

| What | Where | Licence |
| --- | --- | --- |
| QR Code Generator for JavaScript, © 2009 Kazuhiko Arase | `public/vendor/qrcode.js` | MIT, notice in the file |
| Barlow font, © 2017 The Barlow Project Authors | `public/fonts/` | SIL Open Font License 1.1, `public/fonts/LICENSE.txt` |

Nothing else is bundled, and there are no npm dependencies. In PowerPoint, the plug-in page also loads `office.js` from
Microsoft's servers, under Microsoft's own terms. The Docker setup uses the official `node` and `caddy` images.

PowerPoint is a trademark of Microsoft. "QR Code" is a registered trademark of DENSO WAVE. This project is not
affiliated with or endorsed by Microsoft, DENSO WAVE or Anthropic.
