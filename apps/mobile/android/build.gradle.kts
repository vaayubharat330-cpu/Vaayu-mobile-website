allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

val newBuildDir: Directory =
    rootProject.layout.buildDirectory
        .dir("../../build")
        .get()
rootProject.layout.buildDirectory.value(newBuildDir)

subprojects {
    val newSubprojectBuildDir: Directory = newBuildDir.dir(project.name)
    project.layout.buildDirectory.value(newSubprojectBuildDir)
}
// flutter_ringtone_player (driver order alert sound) still declares compileSdk 33; AndroidX it uses needs 34+.
subprojects {
    val raiseCompileSdk = { p: Project ->
        if (p.name == "flutter_ringtone_player") {
            (p.extensions.getByName("android") as groovy.lang.GroovyObject).invokeMethod("compileSdkVersion", 36)
        }
    }
    if (state.executed) raiseCompileSdk(this) else afterEvaluate { raiseCompileSdk(this) }
}
subprojects {
    project.evaluationDependsOn(":app")
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
