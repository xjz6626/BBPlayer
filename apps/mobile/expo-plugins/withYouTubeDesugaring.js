const { withAppBuildGradle } = require('expo/config-plugins')

module.exports = (config) =>
	withAppBuildGradle(config, (config) => {
		const marker = '// YouTube extractor Java NIO support'
		if (!config.modResults.contents.includes(marker)) {
			config.modResults.contents += `
${marker}
android {
    compileOptions {
        coreLibraryDesugaringEnabled true
    }
}
dependencies {
    coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs_nio:2.1.5'
}
`
		}
		return config
	})
