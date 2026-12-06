import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const isOptional = process.argv.includes('--optional');
const androidDir = path.join(rootDir, 'android');
const wrapperPath = path.join(androidDir, 'gradle', 'wrapper', 'gradle-wrapper.properties');
const gradlePropsPath = path.join(androidDir, 'gradle.properties');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');

if (!fs.existsSync(androidDir)) {
  if (isOptional) {
    process.exit(0);
  }
  console.error(
    'Cartella android/ non trovata. Esegui prima `npx cap add android` nella cartella locale del progetto.',
  );
  process.exit(1);
}

if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (/android:screenOrientation\s*=/.test(manifest)) {
    manifest = manifest.replace(
      /android:screenOrientation="[^"]*"/,
      'android:screenOrientation="sensorLandscape"',
    );
  } else {
    manifest = manifest.replace(
      /<activity\b([^>]*)>/,
      '<activity$1 android:screenOrientation="sensorLandscape">',
    );
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('AndroidManifest.xml aggiornato: android:screenOrientation="sensorLandscape".');
}

// Configure Android styles.xml for true fullscreen + display cutout edge-to-edge
const stylesPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('android:windowFullscreen')) {
    styles = styles.replace(
      /(<style\b[^>]*AppTheme\.NoActionBar[^>]*>)/,
      `$1\n        <item name="android:windowFullscreen">true</item>\n        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>\n        <item name="android:windowTranslucentStatus">true</item>\n        <item name="android:windowTranslucentNavigation">true</item>`,
    );
    fs.writeFileSync(stylesPath, styles, 'utf8');
    console.log('styles.xml aggiornato: fullscreen + shortEdges cutout.');
  }
}

// Walk android/app/src/main/java to patch MainActivity for sticky immersive system-bar hiding
const javaSrcDir = path.join(androidDir, 'app', 'src', 'main', 'java');
function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java' || entry.name === 'MainActivity.kt') {
      return full;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity(javaSrcDir);
if (mainActivityPath && mainActivityPath.endsWith('.java')) {
  let act = fs.readFileSync(mainActivityPath, 'utf8');

  // Remove any previously injected duplicate onCreate if the file already has more than one onCreate
  const onCreateMatches = act.match(/(?:protected|public)\s+void\s+onCreate\s*\(\s*Bundle\b/g) || [];
  if (onCreateMatches.length > 1) {
    act = act.replace(
      /\s*@Override\s*protected\s+void\s+onCreate\s*\(\s*Bundle\s+savedInstanceState\s*\)\s*\{\s*super\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;\s*hideSystemBars\s*\(\s*\)\s*;\s*\}/,
      '',
    );
  }

  const requiredImports = [
    'import android.os.Bundle;',
    'import android.view.View;',
    'import androidx.core.view.WindowCompat;',
    'import androidx.core.view.WindowInsetsCompat;',
    'import androidx.core.view.WindowInsetsControllerCompat;',
  ];
  const missingImports = requiredImports.filter((imp) => !act.includes(imp));
  if (missingImports.length > 0) {
    act = act.replace(
      /(package\s+[^;]+;\s*)/,
      `$1\n${missingImports.join('\n')}\n`,
    );
  }

  if (!act.includes('hideSystemBars(') || !act.includes('private void hideSystemBars()')) {
    if (!act.includes('private void hideSystemBars()')) {
      const hideMethod = `
    private void hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            );
        }
    }
`;
      act = act.replace(/(public class MainActivity extends BridgeActivity\s*\{)/, `$1\n${hideMethod}`);
    }
  }

  const hasOnCreate = /(?:protected|public)\s+void\s+onCreate\s*\(\s*Bundle\b/.test(act);
  if (hasOnCreate) {
    act = act.replace(
      /((?:protected|public)\s+void\s+onCreate\s*\(\s*Bundle\b[^)]*\)\s*\{[\s\S]*?super\.onCreate\([^)]*\)\s*;)(?![\s\S]*?hideSystemBars\s*\(\s*\)\s*;)/,
      '$1\n        hideSystemBars();',
    );
  } else {
    const onCreateMethod = `
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hideSystemBars();
    }
`;
    act = act.replace(/(public class MainActivity extends BridgeActivity\s*\{)/, `$1\n${onCreateMethod}`);
  }

  const hasWindowFocus = /public\s+void\s+onWindowFocusChanged\s*\(\s*boolean\b/.test(act);
  if (hasWindowFocus) {
    act = act.replace(
      /(public\s+void\s+onWindowFocusChanged\s*\(\s*boolean\s+(\w+)\s*\)\s*\{[\s\S]*?super\.onWindowFocusChanged\(\2\)\s*;)(?![\s\S]*?hideSystemBars\s*\(\s*\)\s*;)/,
      '$1\n        if ($2) {\n            hideSystemBars();\n        }',
    );
  } else {
    const focusMethod = `
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
        }
    }
`;
    act = act.replace(/(public class MainActivity extends BridgeActivity\s*\{)/, `$1\n${focusMethod}`);
  }

  fs.writeFileSync(mainActivityPath, act, 'utf8');
  console.log('MainActivity.java aggiornata per nascondere barra superiore e inferiore Android.');
}

if (fs.existsSync(wrapperPath)) {
  let wrapperContent = fs.readFileSync(wrapperPath, 'utf8');

  wrapperContent = wrapperContent.replace(
    /^(distributionUrl=.*)-all\.zip\s*$/m,
    '$1-bin.zip',
  );

  if (/^networkTimeout=/m.test(wrapperContent)) {
    wrapperContent = wrapperContent.replace(/^networkTimeout=.*$/m, 'networkTimeout=300000');
  } else {
    wrapperContent = `${wrapperContent.trimEnd()}\nnetworkTimeout=300000\n`;
  }

  fs.writeFileSync(wrapperPath, wrapperContent, 'utf8');

  let gradleProps = fs.existsSync(gradlePropsPath)
    ? fs.readFileSync(gradlePropsPath, 'utf8')
    : '';

  const timeoutProps = [
    ['systemProp.http.connectionTimeout', '120000'],
    ['systemProp.http.socketTimeout', '120000'],
    ['systemProp.https.connectionTimeout', '120000'],
    ['systemProp.https.socketTimeout', '120000'],
  ];

  for (const [key, value] of timeoutProps) {
    const regex = new RegExp(`^${key.replace(/\./g, '\\.')}=.*$`, 'm');
    if (regex.test(gradleProps)) {
      gradleProps = gradleProps.replace(regex, `${key}=${value}`);
    } else {
      gradleProps = `${gradleProps.trimEnd()}\n${key}=${value}\n`;
    }
  }

  fs.writeFileSync(gradlePropsPath, gradleProps.trimStart(), 'utf8');

  console.log(
    'Configurazione Gradle aggiornata (-bin.zip + networkTimeout=300000). Ora esegui "Sync Project with Gradle Files" in Android Studio.',
  );
}
