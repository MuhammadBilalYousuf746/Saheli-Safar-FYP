import React from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLanguage } from '../localization/LanguageProvider';
import { colors as c } from '../theme/colors';
import DriveIcon from './DriveIcon';

export function Copy({ children, title, small, muted, style, ltr, ...props }) {
  const { rtl } = useLanguage();
  return <Text {...props} style={[{ color: muted ? c.textSecondary : c.textPrimary, fontFamily: rtl && !ltr ? 'Urdu' : title ? 'Jakarta' : 'DM_Sans', fontSize: title ? 29 : small ? 13 : 15, lineHeight: title ? (rtl ? 48 : 38) : (rtl ? 30 : small ? 20 : 24), textAlign: rtl && !ltr ? 'right' : 'left', writingDirection: rtl && !ltr ? 'rtl' : 'ltr' }, style, rtl && !ltr && { fontFamily: 'Urdu', lineHeight: title ? 48 : 30 }]}>{children}</Text>;
}
export function Row({ children, style }) {
  const { rtl } = useLanguage();
  return <View style={[{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 12 }, style]}>{children}</View>;
}
export function Page({ children, footer, refreshControl }) {
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={['top', 'left', 'right', 'bottom']}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" refreshControl={refreshControl} contentContainerStyle={s.page}>
        {children}{footer && <View style={{ marginTop: 24 }}>{footer}</View>}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
export function Button({ label, onPress, busy, secondary, disabled, style }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }} disabled={disabled || busy} onPress={onPress} style={({ pressed }) => [s.button, { backgroundColor: secondary ? c.surface : c.primary, borderColor: secondary ? c.border : c.primary, opacity: disabled ? 0.5 : pressed ? 0.78 : 1 }, style]}>
    {busy ? <ActivityIndicator color={secondary ? c.primary : c.white} /> : <Copy style={{ textAlign: 'center', color: secondary ? c.primary : c.white }}>{label}</Copy>}
  </Pressable>;
}
export function LanguageSwitch() {
  const { language, selectLanguage, t, saveError } = useLanguage();
  return <View><View style={s.language}>{[['en', 'English'], ['ur', 'اردو']].map(([code, label]) => <Pressable key={code} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: language === code }} onPress={() => selectLanguage(code)} style={[s.languageOption, language === code && { backgroundColor: c.primary }]}><Text style={{ fontFamily: code === 'ur' ? 'Urdu' : 'DM_Sans_Bold', fontSize: code === 'ur' ? 18 : 12, color: language === code ? c.white : c.primary }}>{label}</Text></Pressable>)}</View>{saveError && <Copy small>{t('languageSave')}</Copy>}</View>;
}
export function BrandHeader({ back }) {
  const { t } = useLanguage();
  const narrow = useWindowDimensions().width < 350;
  return <Row style={{ justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap' }}>
    <Row style={{ gap: narrow ? 7 : 9 }}>{back ? <IconButton name="back" label={t('back')} onPress={back} /> : <View style={[s.brandMark, narrow && { width: 36, height: 40 }]}><DriveIcon name="vehicle" size={24} color={c.white} /></View>}<View><Copy style={{ fontFamily: 'Jakarta', fontSize: narrow ? 13 : 16 }}>{t('brand')}</Copy><Copy muted small style={{ fontSize: narrow ? 9 : 11 }}>{t('captain')}</Copy></View></Row>
    <LanguageSwitch />
  </Row>;
}
export function IconButton({ name, label, onPress }) {
  const { rtl } = useLanguage();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[s.iconButton, name === 'back' && rtl && { transform: [{ scaleX: -1 }] }]}><DriveIcon name={name} /></Pressable>;
}
export function Field({ label, value, onChangeText, error, secret, ltr = false, ...props }) {
  const { t, rtl } = useLanguage();
  const [visible, setVisible] = React.useState(false);
  const [focus, setFocus] = React.useState(false);
  return <View style={{ gap: 7, marginBottom: 17 }}>
    <Copy style={{ fontSize: 14, color: c.textPrimary }}>{label}</Copy>
    <View style={[s.inputWrap, { borderColor: error ? c.error : focus ? c.primary : c.border }]}>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} autoCorrect={false} placeholderTextColor={c.textSecondary} {...props} secureTextEntry={secret && !visible} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} style={{ flex: 1, minWidth: 0, fontFamily: rtl && !ltr && !secret ? 'Urdu' : 'DM_Sans', fontSize: 16, color: c.textPrimary, minHeight: 54, paddingVertical: 9, textAlign: rtl && !ltr && !secret ? 'right' : 'left', writingDirection: rtl && !ltr && !secret ? 'rtl' : 'ltr', outlineStyle: 'none' }} />
      {secret && <Pressable accessibilityRole="button" accessibilityLabel={t(visible ? 'hide' : 'show')} onPress={() => setVisible(!visible)} style={{ minHeight: 48, minWidth: 48, justifyContent: 'center' }}><Copy small style={{ color: c.primary, textAlign: 'center' }}>{t(visible ? 'hide' : 'show')}</Copy></Pressable>}
    </View>
    {!!error && <Copy small accessibilityLiveRegion="polite" style={{ color: c.error }}>{error}</Copy>}
  </View>;
}
export function Card({ children, style }) { return <View style={[s.card, style]}>{children}</View>; }
export function Notice({ children, error }) { return <View accessibilityLiveRegion="polite" style={{ padding: 14, marginVertical: 12, borderRadius: 16, backgroundColor: error ? c.errorSoft : c.primarySoft }}><Copy small style={{ color: error ? c.error : c.primary }}>{children}</Copy></View>; }
export function Section({ children }) { return <Copy style={{ fontFamily: 'DM_Sans_Bold', fontSize: 17, marginTop: 24, marginBottom: 12 }}>{children}</Copy>; }
export function MenuItem({ icon, label, onPress, body }) {
  const { rtl } = useLanguage();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}><Row style={{ paddingVertical: 13 }}><View style={s.iconButton}><DriveIcon name={icon} /></View><View style={{ flex: 1 }}><Copy style={{ fontFamily: 'DM_Sans_Bold' }}>{label}</Copy>{body && <Copy small muted>{body}</Copy>}</View><View style={rtl && { transform: [{ scaleX: -1 }] }}><DriveIcon name="arrow" size={18} /></View></Row></Pressable>;
}
const s = StyleSheet.create({
  page: { padding: 22, paddingBottom: 32, width: '100%', maxWidth: 580, alignSelf: 'center', flexGrow: 1 },
  button: { borderWidth: 1, borderRadius: 18, minHeight: 56, padding: 13, justifyContent: 'center', alignItems: 'center' },
  language: { flexDirection: 'row', padding: 3, borderWidth: 1, borderColor: c.border, borderRadius: 15, backgroundColor: c.white },
  languageOption: { minHeight: 40, minWidth: 58, paddingHorizontal: 10, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  brandMark: { width: 43, height: 43, borderRadius: 15, backgroundColor: c.primary, justifyContent: 'center', alignItems: 'center' },
  iconButton: { width: 44, height: 44, borderRadius: 15, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: 1.5, paddingHorizontal: 15, backgroundColor: c.white },
  card: { borderWidth: 1, borderColor: c.border, borderRadius: 24, backgroundColor: c.white, padding: 20, marginBottom: 12 },
});
