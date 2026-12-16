import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Google Maps key for the map in the app: kept in android/local.properties (googleMapsAndroidKey=...), never committed.
val googleMapsAndroidKey: String = run {
    val props = Properties()
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { props.load(it) }
    (project.findProperty("googleMapsAndroidKey") as String?) ?: props.getProperty("googleMapsAndroidKey") ?: ""
}

android {
    namespace = "com.example.vaayu_mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.example.vaayu_mobile"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName

        // Plain-http connections (to a laptop on the same Wi-Fi) are allowed only when a test build
        // asks for them with -Pvaayu.allowCleartext=true. Store builds keep the Android default (https only).
        manifestPlaceholders["usesCleartextTraffic"] =
            (project.findProperty("vaayu.allowCleartext")?.toString() == "true").toString()

        manifestPlaceholders["googleMapsKey"] = googleMapsAndroidKey

        ndk {
            abiFilters.addAll(listOf("arm64-v8a", "armeabi-v7a", "x86_64"))
        }
    }

    // Two apps from one codebase: VAAYU (customers and businesses) and VAAYU Partner (drivers and
    // fleet owners). Each has its own app ID so both can be installed on one phone.
    //   flutter build apk --flavor customer -t lib/main_customer.dart
    //   flutter build apk --flavor driver   -t lib/main_driver.dart
    flavorDimensions += "app"
    productFlavors {
        create("customer") {
            dimension = "app"
            applicationId = "in.vaayu.customer"
            manifestPlaceholders["appName"] = "Vaayu"
        }
        create("driver") {
            dimension = "app"
            applicationId = "in.vaayu.partner"
            manifestPlaceholders["appName"] = "Vaayu Partner"
        }
    }

    buildTypes {
        release {
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
