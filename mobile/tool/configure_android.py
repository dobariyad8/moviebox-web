#!/usr/bin/env python3
"""Configure generated Flutter Android files for a private network-video app.

Runs after 'flutter create --platforms=android' on the build runner.
No secrets are placed in the APK. Allow HTTP only because some user-authorized
video sources still use HTTP; prefer HTTPS where available.
"""
from pathlib import Path
from xml.etree import ElementTree as ET

manifest = Path("android/app/src/main/AndroidManifest.xml")
if not manifest.is_file():
    raise SystemExit(f"Missing {manifest}; run flutter create first")
ET.register_namespace("android", "http://schemas.android.com/apk/res/android")
tree = ET.parse(manifest)
root = tree.getroot()
android = "{http://schemas.android.com/apk/res/android}"
if not any(node.get(android + "name") == "android.permission.INTERNET"
           for node in root.findall("uses-permission")):
    node = ET.Element("uses-permission")
    node.set(android + "name", "android.permission.INTERNET")
    root.insert(0, node)
application = root.find("application")
if application is None:
    raise SystemExit("AndroidManifest.xml has no application element")
application.set(android + "label", "MovieBox")
application.set(android + "usesCleartextTraffic", "true")
tree.write(manifest, encoding="utf-8", xml_declaration=True)
print("Configured Android Internet permission and HTTP VLC network playback.")
