plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// The release workflow passes the version of the whole repository, such as
// 1.2.3 or 1.2.3-rc.1. A candidate counts as older than its release.
val version = providers.gradleProperty("appVersion").getOrElse("0.0.0")
val versionParts = Regex("""(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?""").matchEntire(version)
    ?: error("appVersion must look like 1.2.3 or 1.2.3-rc.1, not $version")

android {
    namespace = "io.github.meldgrove.todo"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "io.github.meldgrove.todo"
        minSdk = 31
        targetSdk = 37
        versionName = version
        val (major, minor, patch, candidate) = versionParts.destructured
        versionCode = ((major.toInt() * 100 + minor.toInt()) * 100 + patch.toInt()) * 100 + (candidate.toIntOrNull() ?: 99)
    }

    // Releases are signed with a key outside the repository, passed as
    // environment variables. Without it, the release build stays unsigned.
    val keystore = providers.environmentVariable("TODO_KEYSTORE").orNull
    if (keystore != null) {
        signingConfigs.create("release") {
            storeFile = file(keystore)
            storePassword = providers.environmentVariable("TODO_KEYSTORE_PASSWORD").get()
            keyAlias = "todo"
            keyPassword = providers.environmentVariable("TODO_KEYSTORE_PASSWORD").get()
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            if (keystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // Leaves out the encrypted dependency list for Google Play, which nobody
    // else can read.
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    lint {
        warningsAsErrors = true
        // Versions are Dependabot's job.
        disable += setOf("GradleDependency", "AndroidGradlePluginVersion", "NewerVersionAvailable", "OldTargetApi")
    }
}

// Written by dev/sync-vectors.mjs: the rules of sync that every version of
// To Do follows.
tasks.withType<Test>().configureEach {
    val vectors = rootDir.resolve("../test/sync-vectors.json")
    inputs.file(vectors)
    systemProperty("vectors", vectors.path)
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.work:work-runtime:2.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    testImplementation("junit:junit:4.13.2")
}
