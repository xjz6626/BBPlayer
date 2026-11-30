const {
	withGradleProperties,
	withAppBuildGradle,
} = require('expo/config-plugins')

const withAbiFilters = (config, { abiFilters = ['arm64-v8a'] } = {}) => {
	// Set gradle.properties
	config = withGradleProperties(config, (config) => {
		// Convert array to comma-separated string for gradle.properties
		const architecturesString = abiFilters.join(',')

		// Set the reactNativeArchitectures property
		config.modResults = config.modResults.filter(
			(item) => !item.key || item.key !== 'reactNativeArchitectures',
		)

		config.modResults.push({
			type: 'property',
			key: 'reactNativeArchitectures',
			value: architecturesString,
		})

		return config
	})

	// Set build.gradle ndk.abiFilters
	config = withAppBuildGradle(config, (config) => {
		const abiFiltersString = abiFilters.map((abi) => `"${abi}"`).join(', ')
		const defaultConfig = /^(\s*defaultConfig\s*\{)[ \t]*$/m

		if (!defaultConfig.test(config.modResults.contents)) {
			throw new Error('Could not find defaultConfig in Android app/build.gradle.')
		}

		// Insert at the block opening, before fields that may interpolate Groovy expressions.
		config.modResults.contents = config.modResults.contents.replace(
			defaultConfig,
			`$1
        ndk {
            abiFilters ${abiFiltersString}
        }`,
		)

		return config
	})

	return config
}

module.exports = withAbiFilters
