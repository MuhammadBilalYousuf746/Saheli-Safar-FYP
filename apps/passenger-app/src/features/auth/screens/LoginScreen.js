import { useReducedMotion } from '../../../theme/useReducedMotion';
import { colors } from "../../../theme/colors";
import { useRouter } from "expo-router";

import React, { useEffect, useRef, useState } from "react";

import {
    Animated,
    Easing,
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    useWindowDimensions,
} from "react-native";
import { notifications, safeFeedbackMessage } from "../../../notifications/notification-store";

import ScreenContainer from "../../../components/ScreenContainer";
import SaheliLoader from '../../../components/SaheliLoader';

import LoginBackground from "../components/login/LoginBackground";
import LoginArtwork from "../components/login/LoginArtwork";

import styles from "../styles/login.styles";
import { validateLoginIdentifier } from "../validation";

// Real Passenger Login API
import { useAuthSession } from "../context/AuthSessionContext";

// Secure authentication session


export default function LoginScreen() {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const { signIn, cancelSignIn } = useAuthSession();
  useEffect(() => () => cancelSignIn(), [cancelSignIn]);
    const { height } = useWindowDimensions();

    const compact = height < 760;
    const veryCompact = height < 680;

    // Email address OR Pakistani mobile number.
    const [identifier, setIdentifier] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [phoneFocused, setPhoneFocused] = useState(false);
    const [passwordFocused, setPasswordFocused] = useState(false);
    const [keyboardVisible, setKeyboardVisible] = useState(false);

    const [isLoggingIn, setIsLoggingIn] = useState(false);
    const [loginError, setLoginError] = useState("");
    // SRS 4.2 Alternate Flow B: guide users with an unfinished registration.
    const [registrationIncomplete, setRegistrationIncomplete] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const loginInProgress = useRef(false);

    const fade = useRef(new Animated.Value(0)).current;
    const rise = useRef(new Animated.Value(12)).current;
    useEffect(() => { Keyboard.dismiss(); }, []);

    useEffect(() => {
        const animation = Animated.parallel([
            Animated.timing(fade, {
                toValue: 1,
                duration: reducedMotion ? 0 : 260,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: Platform.OS !== 'web',
            }),
            Animated.timing(rise, {
                toValue: 0,
                duration: reducedMotion ? 0 : 260,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: Platform.OS !== 'web',
            }),
        ]);

        animation.start();

        return () => animation.stop();
    }, [fade, rise, reducedMotion]);

    useEffect(() => {
        const show = Keyboard.addListener(
            Platform.OS === "ios"
                ? "keyboardWillShow"
                : "keyboardDidShow",
            () => setKeyboardVisible(true)
        );

        const hide = Keyboard.addListener(
            Platform.OS === "ios"
                ? "keyboardWillHide"
                : "keyboardDidHide",
            () => setKeyboardVisible(false)
        );

        return () => {
            show.remove();
            hide.remove();
        };
    }, []);

    // Detect whether the user typed an email or a phone number.
    const cleanIdentifier = identifier.trim();
    const isEmail = cleanIdentifier.includes("@");

    const loginEmail =
        isEmail &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanIdentifier)
            ? cleanIdentifier.toLowerCase()
            : null;

    // Accepts 03001234567, 3001234567, +923001234567 or 923001234567.
    const phoneDigits = isEmail
        ? ""
        : cleanIdentifier.replace(/\D/g, "").replace(/^(92|0)/, "");

    const loginPhone = /^3\d{9}$/.test(phoneDigits)
        ? `+92${phoneDigits}`
        : null;

    const isValidIdentifier = Boolean(loginEmail || loginPhone);

    // Field errors show under each field after the first press of Log In,
    // and update as the user types.
    const identifierError = validateLoginIdentifier(identifier);
    const passwordError = password ? "" : "Please enter your password.";
    const canLogin = !identifierError && !passwordError;

    // Server errors: wrong credentials go under the password field and
    // account problems (pending, suspended) under the email/mobile field.
    const [serverIdentifierError, setServerIdentifierError] = useState("");
    const [serverPasswordError, setServerPasswordError] = useState("");

    const shownIdentifierError = (submitted && identifierError) || serverIdentifierError;
    const shownPasswordError = (submitted && passwordError) || serverPasswordError;

    // ==========================================
    // REAL PASSENGER LOGIN + SECURE SESSION
    // ==========================================
    const handleLogin = async () => {
        if (loginInProgress.current) return;

        Keyboard.dismiss();
        setLoginError("");
        setServerIdentifierError("");
        setServerPasswordError("");
        setRegistrationIncomplete(false);
        setSubmitted(true);

        if (!canLogin) return;

        try {
            loginInProgress.current = true;
            setIsLoggingIn(true);

            const accepted = await signIn({ email: loginEmail, phone: loginPhone, password });
            if (accepted) setPassword("");
        } catch (error) {
            const message = safeFeedbackMessage(error.message, "Unable to log in. Please try again.");
            setRegistrationIncomplete(error.code === "REGISTRATION_INCOMPLETE");

            if (error.status === 401) {
                setServerPasswordError(message);
            } else if (error.status === 403) {
                setServerIdentifierError(message);
            } else if (error.status === 400 && /email|phone|mobile/i.test(message)) {
                setServerIdentifierError(message);
            } else {
                // Network, rate limit or server problems are not about one field.
                setLoginError(message);
                notifications.notify({ type: "error", title: "Unable to Sign In", message });
            }
        } finally {
            loginInProgress.current = false;
            setIsLoggingIn(false);
        }
    };

    const handleForgotPassword = () => {
        Keyboard.dismiss();
        router.navigate("/(public)/forgot-password");
    };

    return (
        <ScreenContainer padded={false}>
            <View style={styles.root}>
                {/* Background */}
                <View
                    pointerEvents="none"
                    style={StyleSheet.absoluteFill}
                >
                    <LoginBackground />
                </View>

                <KeyboardAvoidingView
                    style={styles.keyboardContainer}
                    behavior={Platform.OS === "ios" ? "padding" : undefined}
                >
                    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
                        contentContainerStyle={[
                            styles.content,
                            compact && styles.contentCompact,
                            keyboardVisible && styles.contentKeyboard,
                        ]}
                    >
                        <View
                            style={[
                                styles.middle,
                                keyboardVisible && styles.middleKeyboard,
                            ]}
                        >
                            {/* Gateway illustration */}
                            {!keyboardVisible && (
                                <Animated.View
                                    style={[
                                        styles.artwork,
                                        compact && styles.artworkCompact,
                                        veryCompact && styles.artworkTiny,
                                        {
                                            opacity: fade,
                                            transform: [{ translateY: rise }],
                                        },
                                    ]}
                                >
                                    <LoginArtwork />
                                </Animated.View>
                            )}

                            {/* Heading */}
                            <Animated.View
                                style={[
                                    styles.intro,
                                    keyboardVisible && styles.introKeyboard,
                                    {
                                        opacity: fade,
                                        transform: [{ translateY: rise }],
                                    },
                                ]}
                            >
                                {!keyboardVisible && (
                                    <Text style={styles.eyebrow}>
                                        YOUR JOURNEY AWAITS
                                    </Text>
                                )}

                                <Text
                                    style={[
                                        styles.title,
                                        keyboardVisible && styles.titleKeyboard,
                                    ]}
                                >
                                    Welcome{" "}
                                    <Text style={styles.titleAccent}>
                                        back.
                                    </Text>
                                </Text>

                                {!keyboardVisible && (
                                    <Text style={styles.description}>
                                        Your familiar place, your next journey.
                                        Sign in and pick up where you left off.
                                    </Text>
                                )}
                            </Animated.View>

                            {/* Login form */}
                            <View
                                style={[
                                    styles.form,
                                    compact && styles.formCompact,
                                    keyboardVisible && styles.formKeyboard,
                                ]}
                            >
                                <Text style={styles.fieldLabel}>
                                    EMAIL OR MOBILE NUMBER
                                </Text>

                                <View
                                    style={[
                                        styles.inputWrap,
                                        phoneFocused && styles.inputFocused,
                                        !!shownIdentifierError && styles.inputError,
                                    ]}
                                >
                                    <TextInput keyboardAppearance="dark" selectionColor={colors.primary} underlineColorAndroid="transparent"
                                        value={identifier}
                                        onChangeText={(value) => {
                                            setIdentifier(value);
                                            setServerIdentifierError("");
                                            setRegistrationIncomplete(false);
                                        }}
                                        onFocus={() => setPhoneFocused(true)}
                                        onBlur={() => setPhoneFocused(false)}
                                        keyboardType="email-address"
                                        textContentType="username"
                                        autoComplete="username"
                                        autoCapitalize="none"
                                        autoCorrect={false}
                                        placeholder="you@example.com or 0300 1234567"
                                        placeholderTextColor={colors.textMuted}
                                        maxLength={254}
                                        style={styles.input}
                                        accessibilityLabel="Email address or mobile number"
                                    />

                                    {isValidIdentifier && (
                                        <View style={styles.validCircle}>
                                            <Text style={styles.validCheck}>
                                                ✓
                                            </Text>
                                        </View>
                                    )}
                                </View>

                                {!!shownIdentifierError && (
                                    <Text accessibilityRole="alert" style={styles.fieldError}>
                                        {shownIdentifierError}
                                    </Text>
                                )}
                                {registrationIncomplete && (
                                    <Pressable
                                        onPress={() => router.navigate("/(public)/register")}
                                        accessibilityRole="button"
                                        accessibilityLabel="Finish registration"
                                        style={styles.finishRegistration}
                                    >
                                        <Text style={styles.registerLink}>Finish registration ↗</Text>
                                    </Pressable>
                                )}

                                <View style={styles.passwordHeader}>
                                    <Text style={styles.fieldLabel}>
                                        PASSWORD
                                    </Text>

                                    <Pressable
                                        onPress={handleForgotPassword}
                                        accessibilityRole="button"
                                        accessibilityLabel="Forgot password"
                                    >
                                        <Text style={styles.forgotText}>
                                            Forgot password?
                                        </Text>
                                    </Pressable>
                                </View>

                                <View
                                    style={[
                                        styles.inputWrap,
                                        passwordFocused && styles.inputFocused,
                                        !!shownPasswordError && styles.inputError,
                                    ]}
                                >
                                    <TextInput keyboardAppearance="dark" selectionColor={colors.primary} underlineColorAndroid="transparent"
                                        value={password}
                                        onChangeText={(value) => {
                                            setPassword(value);
                                            setServerPasswordError("");
                                        }}
                                        onFocus={() => setPasswordFocused(true)}
                                        onBlur={() => setPasswordFocused(false)}
                                        secureTextEntry={!showPassword}
                                        autoComplete="current-password"
                                        placeholder="Enter your password"
                                        placeholderTextColor={colors.textMuted}
                                        style={styles.input}
                                        accessibilityLabel="Password"
                                    />

                                    <Pressable
                                        onPress={() =>
                                            setShowPassword((v) => !v)
                                        }
                                        style={styles.eyeButton}
                                        accessibilityRole="button"
                                        accessibilityLabel="Toggle password visibility"
                                    >
                                        <Text style={styles.eyeText}>
                                            {showPassword ? "Hide" : "Show"}
                                        </Text>
                                    </Pressable>
                                </View>
                                {!!shownPasswordError && (
                                    <Text accessibilityRole="alert" style={styles.fieldError}>
                                        {shownPasswordError}
                                    </Text>
                                )}
                                {/* Keep the form and actions together within the centered composition. */}
                                <View style={styles.actions}>
                                    {!!loginError && <Text accessibilityRole="alert" style={styles.error}>{loginError}</Text>}
                                    {/* Always pressable: pressing it shows what is missing under each field. */}
                                    <Pressable
                                        onPress={handleLogin}
                                        disabled={isLoggingIn}
                                        accessibilityRole="button"
                                        accessibilityLabel="Log in"
                                        accessibilityState={{ busy: isLoggingIn }}
                                        style={({ pressed }) => [
                                            styles.loginButton,
                                            isLoggingIn && styles.loginDisabled,
                                            pressed && !isLoggingIn && styles.loginPressed,
                                        ]}
                                    >
                                        <Text style={[styles.loginText, isLoggingIn && { color: colors.textMuted }]}>
                                            Log In
                                        </Text>

                                        <View style={styles.arrowCircle}>
                                            {isLoggingIn ? <SaheliLoader mode="inline" color={colors.textOnPrimary} label="Signing in" /> : <Text style={styles.arrowText}>→</Text>}
                                        </View>
                                    </Pressable>

                                    {!keyboardVisible && (
                                        <View style={styles.registerRow}>
                                            <Text style={styles.registerPrompt}>
                                                New to Saheli Safar?
                                            </Text>

                                            <Pressable
                                                onPress={() =>
                                                    router.navigate("/(public)/register")
                                                }
                                                accessibilityRole="button"
                                                accessibilityLabel="Create an account"
                                            >
                                                <Text style={styles.registerLink}>
                                                    Create an account ↗
                                                </Text>
                                            </Pressable>
                                        </View>
                                    )}
                                </View>
                            </View>
                            {!keyboardVisible && (
                                <View style={styles.footer}>
                                    <Text style={styles.footerNote}>
                                        THE NEXT CHAPTER STARTS HERE.
                                    </Text>
                                </View>
                            )}
                        </View>
                    </ScrollView>
                </KeyboardAvoidingView>
            </View>
        </ScreenContainer>
    );
}
