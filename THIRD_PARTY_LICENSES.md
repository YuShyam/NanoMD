# Third-Party Open-Source Licenses

NanoMD bundles the following audited, offline open-source libraries directly in `dist/vendor/` and `src-tauri/Cargo.toml`:

## Frontend Bundles (`dist/vendor/`)

| Package | Version | License | Upstream |
| :--- | :---: | :---: | :--- |
| **markdown-it** | `15.3.0` | MIT | https://github.com/markdown-it/markdown-it |
| **DOMPurify** (Cure53) | `3.5.2` | Apache-2.0 / MPL-2.0 | https://github.com/cure53/DOMPurify |
| **highlight.js** (`@highlightjs/cdn-assets`) | `11.13.0` | BSD-3-Clause | https://github.com/highlightjs/highlight.js |

## Rust / Desktop Core (`src-tauri/Cargo.toml`)

| Crate | Version | License | Upstream |
| :--- | :---: | :---: | :--- |
| **tauri** | `2.x` | MIT / Apache-2.0 | https://github.com/tauri-apps/tauri |
| **tauri-plugin-dialog** | `2.x` | MIT / Apache-2.0 | https://github.com/tauri-apps/plugins-workspace |
| **encoding_rs** | `0.8` | MIT / Apache-2.0 | https://github.com/hsivonen/encoding_rs |
| **serde** / **serde_json** | `1.x` | MIT / Apache-2.0 | https://github.com/serde-rs/serde |

All third-party libraries remain the property of their respective copyright holders and are redistributed in full compliance with their licenses.

## Bundled Frontend License Notices

### markdown-it (`15.3.0`) — MIT License

Copyright (c) 2014 Vitaly Puzrin, Alex Kocharin.

Licensed under the MIT License. See the full upstream license text at:
https://github.com/markdown-it/markdown-it/blob/master/LICENSE

### DOMPurify (`3.5.2`) — Apache-2.0 / MPL-2.0

Copyright (c) Cure53 and other contributors.

Dual-licensed under the Apache License, Version 2.0, and the Mozilla Public License 2.0.
NanoMD elects to comply with the Apache License, Version 2.0.
See the full upstream license text at:
https://github.com/cure53/DOMPurify/blob/3.5.2/LICENSE

### highlight.js (`11.13.0`) — BSD-3-Clause

Copyright (c) 2006, Ivan Sagalaev.
Copyright (c) 2006-2026 Josh Goebel <hello@joshgoebel.com> and other contributors.

All rights reserved. Licensed under the BSD 3-Clause License.
See the full upstream license text at:
https://github.com/highlightjs/highlight.js/blob/main/LICENSE
