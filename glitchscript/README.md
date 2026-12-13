# Glitch Script (command line)

Run Glitch Script programs on your computer. Same language as the site's playground,
plus `readfile`, `writefile`, `appendfile`, `fileexists` and `geturl`.

    glitch hello.glt
    glitch --version

## Install

- Windows (winget, once the package is accepted): `winget install DaeGlitch.GlitchScript`
- Any system with Node 18+: `node cli.mjs examples/hello.glt`

## Releasing a Windows build

    git tag glitchscript-v0.1.0 && git push origin glitchscript-v0.1.0

The workflow builds `glitch.exe`, zips it and publishes a GitHub release. Then copy the zip's
SHA256 into `winget/*.yaml` and submit them to https://github.com/microsoft/winget-pkgs
(`wingetcreate submit`, or a pull request).
