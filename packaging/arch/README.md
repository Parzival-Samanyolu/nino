# Arch Linux

Each GitHub release includes an AppImage, `Nino-<version>-linux-x86_64.AppImage`, which runs on Arch as is and updates itself:

```bash
chmod +x Nino-*-linux-x86_64.AppImage
./Nino-*-linux-x86_64.AppImage
```

The `PKGBUILD` here installs the same AppImage as a regular package (for example, to publish it on the AUR as `nino-ai-bin`): it goes to `/opt/Nino`, adds `nino` to your PATH and a desktop entry. Remove it with `sudo pacman -R nino-ai-bin`. A package install does not update itself; update it with `makepkg -si` from a newer PKGBUILD.

After each release, update `pkgver` and `_appimage`, and put the AppImage's checksum in `sha256sums` (`sha256sum Nino-<version>-linux-x86_64.AppImage`).
