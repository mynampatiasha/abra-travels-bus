# Razorpay SDK Proguard Rules
-keepattributes *Annotation*
-dontwarn com.razorpay.**
-keep class com.razorpay.** {*;}
-optimizations !class/loading/findnode/*
-keepclasseswithmembers class * {
  public <init>(android.content.Context, android.util.AttributeSet, int);
  public <init>(android.content.Context, android.util.AttributeSet);
  public <init>(android.content.Context);
}
-keep class com.google.android.gms.internal.** {*;}
-dontwarn com.google.android.gms.internal.**
