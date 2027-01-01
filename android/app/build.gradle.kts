import java.util.Properties

plugins {
    alias(libs.plugins.android)
    alias(libs.plugins.compose)
    alias(libs.plugins.serialization)
}

// Updates only install over a version with the same signature, so releases need the key that is kept for them.
val signing = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    namespace = "net.fieldcopy.app"
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }
    ndkVersion = "29.0.14206865"

    defaultConfig {
        // The decoder is only built for these phones. Libraries bring parts for others, which could then install the app.
        ndk { abiFilters += "arm64-v8a" }
        applicationId = "net.fieldcopy.app"
        minSdk = 26
        targetSdk = 37
        versionCode = 4000
        versionName = "0.4.0"
    }
    if (!signing.isEmpty) {
        signingConfigs.create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("password")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("password")
        }
    }
    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    buildFeatures {
        buildConfig = true
        compose = true
    }
    testOptions.unitTests.isIncludeAndroidResources = true
}

// The tests call the decoder too, built for this computer.
val target = System.getenv("CARGO_TARGET_DIR") ?: rootProject.file("core/target").path
val buildCoreForTests = tasks.register<Exec>("buildCoreForTests") {
    workingDir(rootProject.file("core"))
    commandLine("cargo", "build", "--locked", "--lib", "--profile", "quick")
}
tasks.withType<Test>().configureEach {
    dependsOn(buildCoreForTests)
    // Only one class loader can have the library, and Robolectric has its own.
    setForkEvery(1)
    systemProperty("java.library.path", "$target/quick")
}

/** Copies the tables, maps and forecast data that the site uses. */
abstract class TableTask : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.NAME_ONLY) abstract val tables: ConfigurableFileCollection
    @get:OutputDirectory abstract val output: DirectoryProperty

    @TaskAction
    fun copy() {
        for (table in tables) table.copyTo(output.get().asFile.resolve(table.name), overwrite = true)
    }
}

/** Collects the licenses of everything in the app. */
abstract class LicensesTask @Inject constructor(private val exec: ExecOperations) : DefaultTask() {
    @get:Input abstract val libraries: ListProperty<String>
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val sources: ConfigurableFileCollection
    @get:Internal abstract val folder: DirectoryProperty
    @get:OutputDirectory abstract val output: DirectoryProperty

    @TaskAction
    fun collect() {
        val list = temporaryDir.resolve("libraries.txt").apply { writeText(libraries.get().joinToString("\n")) }
        exec.exec {
            workingDir(folder)
            commandLine("node", "tools/app/licenses.mjs", output.get().asFile.resolve("licenses.txt").path, list.path)
        }
    }
}

/** Builds the decoder in ../core for phones. */
abstract class CoreTask @Inject constructor(private val exec: ExecOperations) : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val sources: ConfigurableFileCollection
    @get:Internal abstract val folder: DirectoryProperty
    @get:Internal abstract val ndk: DirectoryProperty
    @get:Input abstract val profile: Property<String>
    @get:OutputDirectory abstract val output: DirectoryProperty

    @TaskAction
    fun build() {
        val target = "aarch64-linux-android"
        val bin = ndk.get().dir("toolchains/llvm/prebuilt").asFile.listFiles()!!.first().resolve("bin")
        val name = target.replace('-', '_')
        exec.exec {
            workingDir(folder)
            environment("CARGO_TARGET_${name.uppercase()}_LINKER", bin.resolve("${target}26-clang"))
            environment("CC_$name", bin.resolve("${target}26-clang"))
            environment("AR_$name", bin.resolve("llvm-ar"))
            commandLine("cargo", "build", "--locked", "--lib", "--target", target, "--profile", profile.get())
        }
        val built = System.getenv("CARGO_TARGET_DIR")?.let(::File) ?: folder.get().asFile.resolve("target")
        built.resolve("$target/${profile.get()}/libfieldcopy.so")
            .copyTo(output.get().asFile.resolve("arm64-v8a/libfieldcopy.so"), overwrite = true)
    }
}

androidComponents {
    onVariants { variant ->
        val task = tasks.register<CoreTask>("buildCoreFor${variant.name.replaceFirstChar(Char::uppercase)}") {
            folder = rootProject.layout.projectDirectory.dir("core")
            sources.from(
                fileTree("../core") { exclude("target") },
                fileTree("../../src-tauri/decoder"),
                fileTree("../../tools/forecast") { include("*.toml", "*.rs", "src/*", "forecast.c", "itu/*") },
                fileTree("../../src/decoder") { include("*.onnx", "words/*.txt") },
            )
            ndk = androidComponents.sdkComponents.ndkDirectory
            profile = providers.gradleProperty("coreProfile").orElse("release")
        }
        val copy = tasks.register<TableTask>("copyTableFor${variant.name.replaceFirstChar(Char::uppercase)}") {
            val site = rootProject.file("../src/shack")
            for (name in listOf("entities", "city-table", "land", "land-fine")) tables.from(site.resolve("$name.ts"))
            tables.from(fileTree(site.resolve("forecast")) { include("month*.bin") })
        }
        val licenses = tasks.register<LicensesTask>("licensesFor${variant.name.replaceFirstChar(Char::uppercase)}") {
            libraries = variant.runtimeConfiguration.incoming.artifacts.resolvedArtifacts.map { all ->
                all.map { it.id.componentIdentifier.displayName }.distinct().sorted()
            }
            folder = rootProject.layout.projectDirectory.dir("..")
            sources.from("../core/Cargo.lock", "../../public/licenses.txt", fileTree("../../tools/app") { include("*.mjs", "*.txt") })
        }
        variant.sources.assets?.addGeneratedSourceDirectory(licenses, LicensesTask::output)
        variant.sources.assets?.addGeneratedSourceDirectory(copy, TableTask::output)
        variant.sources.jniLibs?.addGeneratedSourceDirectory(task, CoreTask::output)
    }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.activity)
    implementation(libs.compose.ui)
    implementation(libs.core)
    implementation(libs.lifecycle)
    implementation(libs.material3)
    implementation(libs.nano)
    implementation(libs.navigation.suite)
    implementation(libs.serialization)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.test)
    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    debugImplementation(libs.compose.test.manifest)
}
