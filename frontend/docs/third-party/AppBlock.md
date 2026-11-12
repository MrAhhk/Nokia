# AppBlock browser address adapters

Nokia Launcher adapts four additional browser-package/address-resource pairs from:

- Repository: https://github.com/SadeekFarhan21/AppBlock
- Commit: `2518aa9ae5337324dc59ad4bc46d6cc554b1412c`
- Source: https://github.com/SadeekFarhan21/AppBlock/blob/2518aa9ae5337324dc59ad4bc46d6cc554b1412c/app/src/main/java/dev/appblock/AppBlockerService.kt
- License: https://github.com/SadeekFarhan21/AppBlock/blob/2518aa9ae5337324dc59ad4bc46d6cc554b1412c/LICENSE
- Checked: 2026-11-07

Adapted portion of `BROWSER_URL_BAR_IDS`: Vivaldi `url_bar`, Kiwi `url_bar`, Firefox beta `mozac_browser_toolbar_url_view`, and DuckDuckGo `omnibarTextInput`. The Kotlin map entries were integrated into the existing Java `DumbModeWebPolicy` exact-resource registry. Existing package/domain rules remain independent.

The upstream's blocking Activity, cooldown, Back-navigation behavior, repository/storage, usage tracking and UI were not imported. This adapter coverage is not a guarantee that every version of these browsers exposes the named resource.

Copyright (c) 2026 SadeekFarhan21. MIT License. The complete original notice is bundled in `android/app/src/main/assets/third-party/AppBlock-LICENSE.txt` and consequently in distributed APK assets.
