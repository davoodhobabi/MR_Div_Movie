const fs = require('fs');
const path = require('path');
const {
  AndroidConfig,
  createRunOncePlugin,
  withAndroidManifest,
  withAppBuildGradle,
} = require('expo/config-plugins');
const {
  injectBlock,
} = require('@react-native-tapsell-mediation/tapsell/bin/gradle-editor');

const AD_ID = 'com.google.android.gms.permission.AD_ID';
const AUTO_INIT = 'ir.tapsell.mediation.AUTO_INIT';

function readQuoted(source, key) {
  const match = source.match(new RegExp(`${key}:\\s*['"]([^'"]*)['"]`));
  return match ? match[1].trim() : '';
}

function readSection(projectRoot) {
  const fromFile = {};
  try {
    const source = fs.readFileSync(
      path.join(projectRoot, 'constants', 'tapsell.ts'),
      'utf8',
    );
    fromFile.TapsellMediationAppKey = readQuoted(source, 'appKey');
  } catch {
    fromFile.TapsellMediationAppKey = '';
  }
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(projectRoot, 'app.json'), 'utf8'),
    );
    const section = raw['react-native-tapsell-mediation'] || {};
    if (!fromFile.TapsellMediationAppKey && section.TapsellMediationAppKey) {
      fromFile.TapsellMediationAppKey = section.TapsellMediationAppKey;
    }
    if (section.TapsellMediationAdmobAdapterSignature) {
      fromFile.TapsellMediationAdmobAdapterSignature =
        section.TapsellMediationAdmobAdapterSignature;
    }
    return fromFile;
  } catch {
    return fromFile;
  }
}

function gradleValue(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function withTapsellManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    AndroidConfig.Permissions.ensurePermissions(manifest, [AD_ID]);
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    const meta = application['meta-data'] || [];
    const existing = meta.find((item) => item.$['android:name'] === AUTO_INIT);
    if (existing) {
      existing.$['android:value'] = 'false';
    } else {
      meta.push({
        $: {
          'android:name': AUTO_INIT,
          'android:value': 'false',
        },
      });
    }
    application['meta-data'] = meta;
    return cfg;
  });
}

function withTapsellGradle(config) {
  return withAppBuildGradle(config, (cfg) => {
    const section = readSection(cfg.modRequest.projectRoot);
    const keys = {
      TapsellMediationAppKey: gradleValue(section.TapsellMediationAppKey),
    };
    if (section.TapsellMediationAdmobAdapterSignature) {
      keys.TapsellMediationAdmobAdapterSignature = gradleValue(
        section.TapsellMediationAdmobAdapterSignature,
      );
    }
    const eol = cfg.modResults.contents.includes('\r\n') ? '\r\n' : '\n';
    const dialect =
      cfg.modResults.language === 'kt' || cfg.modResults.language === 'kts'
        ? 'kts'
        : 'groovy';
    const next = injectBlock(cfg.modResults.contents, keys, eol, dialect);
    if (next.changed) cfg.modResults.contents = next.text;
    return cfg;
  });
}

function withTapsell(config) {
  config = withTapsellManifest(config);
  config = withTapsellGradle(config);
  return config;
}

module.exports = createRunOncePlugin(withTapsell, 'with-tapsell', '1.0.0');
