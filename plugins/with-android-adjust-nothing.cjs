const { AndroidConfig, withAndroidManifest } = require('@expo/config-plugins');

/**
 * Sets android:windowSoftInputMode="adjustNothing" on the main Android activity
 * so the OS neither resizes nor pans the window when the soft keyboard opens.
 * Fixed bottom action bars stay anchored in place while KeyboardAwareForm scrolls
 * active inputs above the keyboard inside the ScrollView.
 */
module.exports = function withAndroidAdjustNothing(config) {
  return withAndroidManifest(config, (modConfig) => {
    const mainActivity = AndroidConfig.Manifest.getMainActivityOrThrow(modConfig.modResults);
    mainActivity.$['android:windowSoftInputMode'] = 'adjustNothing';
    return modConfig;
  });
};
