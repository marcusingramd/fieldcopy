# Called by name from native code.
-keepclasseswithmembernames class net.fieldcopy.app.decoder.Native* { native <methods>; }

# ML Kit makes these by name, and its own rule no longer keeps how. Without it, Gemini Nano never works.
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }
