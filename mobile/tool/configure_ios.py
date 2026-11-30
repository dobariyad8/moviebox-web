#!/usr/bin/env python3
"""Apply network transport settings to the generated private iOS Flutter app.

An unsigned app still requires Apple signing before it can be installed.
Allowing unencrypted HTTP is a tradeoff for the user's requested VLC streams;
never submit account credentials over HTTP.
"""
import plistlib
from pathlib import Path

path = Path("ios/Runner/Info.plist")
if not path.exists():
    raise SystemExit("Run flutter create --platforms=ios before configuring iOS.")
with path.open("rb") as f:
    data = plistlib.load(f)
data.setdefault("NSAppTransportSecurity", {})["NSAllowsArbitraryLoads"] = True
data["CFBundleDisplayName"] = "MovieBox"
with path.open("wb") as f:
    plistlib.dump(data, f)
print("Set MovieBox iOS display name and optional HTTP media access.")
