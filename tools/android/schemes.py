"""Writes the colors of src/ui/schemes.ts for the Android app. Run from the top folder of the repository."""
import json, subprocess

SCRIPT = "import('./src/ui/schemes.ts').then((m) => console.log(JSON.stringify(m)))"
m = json.loads(subprocess.run(['node', '--experimental-strip-types', '-e', SCRIPT], capture_output=True, text=True, check=True).stdout)
hex = lambda c: f'Color(0xFF{c[1:].upper()})'
out = '''// Made by tools/android/schemes.py from src/ui/schemes.ts.
package net.fieldcopy.app.ui.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color

enum class Seed(val label: String, val color: Color, val light: ColorScheme, val dark: ColorScheme) {
'''
for name, seed in m['SEEDS'].items():
    out += f'    {name.upper()}(\n        "{name.capitalize()}",\n        {hex(seed)},\n'
    for mode in ('light', 'dark'):
        c = m['SCHEMES'][name][mode]
        roles = {k: v for k, v in c.items() if 'success' not in k.lower()}
        roles |= {
            'background': c['surface'],
            'onBackground': c['onSurface'],
            'surfaceVariant': c['surfaceContainerHighest'],
            'surfaceTint': c['primary'],
        }
        out += f'        {mode}ColorScheme(\n' + ''.join(f'            {k} = {hex(v)},\n' for k, v in roles.items()) + '        ),\n'
    out += '    ),\n'
open('android/app/src/main/kotlin/net/fieldcopy/app/ui/theme/Seed.kt', 'w').write(out + '}\n')
