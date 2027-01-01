import java.util.Properties

plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

val keys = Properties().apply { rootProject.file("signing/signing.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) } }

android {
    namespace = "com.pilupu.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.pilupu.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "0.2"
    }
    signingConfigs {
        create("release") {
            storeFile = rootProject.file("signing/pilupu.jks")
            storePassword = keys.getProperty("password"); keyAlias = "pilupu"; keyPassword = keys.getProperty("password")
        }
    }
    buildTypes { release { isMinifyEnabled = true; isShrinkResources = true; signingConfig = signingConfigs.getByName(if (keys.isEmpty()) "debug" else "release"); // without the key: a build for your own phone, not for Play
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro") } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    buildFeatures { buildConfig = true }
    androidResources { noCompress += listOf("mp3") }
}
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.work:work-runtime-ktx:2.10.5")
}
