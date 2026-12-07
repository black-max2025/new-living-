plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "app.livingideas.ttsbench"
    compileSdk = 34
    defaultConfig {
        applicationId = "app.livingideas.ttsbench"
        minSdk = 24
        targetSdk = 33
        versionCode = 1
        versionName = "0.1-bench"
    }
    buildTypes { release { isMinifyEnabled = false } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    packaging { jniLibs { useLegacyPackaging = true } }
}
dependencies {
    implementation("org.apache.commons:commons-compress:1.26.2")
}
