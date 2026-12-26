plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.bartaauto.bridge"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.bartaauto.bridge"
        minSdk = 24
        targetSdk = 35
        versionCode = 14
        versionName = "1.6.7"
    }

    signingConfigs {
        getByName("debug") {
            val sharedKeystore = file("${System.getProperty("user.home")}/.android/debug.keystore")
            if (sharedKeystore.exists()) {
                storeFile = sharedKeystore
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("debug")
        }
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
}
