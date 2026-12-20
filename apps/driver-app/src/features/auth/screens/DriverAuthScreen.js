/* eslint-disable react-hooks/refs -- The submit lock is read only inside async event handlers; field() only constructs JSX with those callbacks. */
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { BrandHeader, Button, Card, Copy, Field, Notice, Page, Row } from '../../../components/SkyUI';
import DriveArtwork from '../../../components/DriveArtwork';
import DriveIcon from '../../../components/DriveIcon';
import { useLanguage } from '../../../localization/LanguageProvider';
import { errorKey, fieldErrorKey } from '../../../localization/messages';
import { useDriver } from '../context/DriverProvider';
import { completeDriverProfile, loginDriver, registerDriver, resendDriverOTP, verifyDriverOTP } from '../services/driver-auth.api';
import { formatCnic, parseLoginIdentifier, validateCnic, validateLicense, validatePassword, validateVehicle, VEHICLE_TYPES, VEHICLE_CAPACITY } from '../utils/validation';
import { colors as c } from '../../../theme/colors';

const steps = ['personal', 'emailStep', 'documents', 'vehicle', 'secure'];
const titles = ['join', 'inbox', 'identityTitle', 'vehicleTitle', 'passwordTitle'];
const bodies = ['joinBody', 'inboxBody', 'identityBody', 'vehicleBody', 'passwordBody'];
const initial = { fullName: '', email: '', phone: '', otp: '', cnic: '', licenseNumber: '', type: '', make: '', model: '', color: '', year: '', plateNumber: '', seatingCapacity: '', password: '', confirmPassword: '' };

export default function AuthScreen({ registration = false }) {
  const { t, rtl } = useLanguage();
  const { authenticate, draft, setDraft } = useDriver();
  const [form, setForm] = useState(() => registration ? { ...initial, ...draft.form } : { identifier: '', password: '' });
  const [step, setStep] = useState(() => registration ? draft.step || 0 : 0);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The server's own words when no specific translation fits, so the real
  // reason is visible instead of only "could not be completed".
  const [errorDetail, setErrorDetail] = useState('');
  const [notice, setNotice] = useState('');
  // Server errors shown under the field they concern (message keys).
  const [serverErrors, setServerErrors] = useState({});
  const [seconds, setSeconds] = useState(0);
  const locked = useRef(false);
  const update = (key) => (value) => { setForm((old) => ({ ...old, [key]: value })); setError(''); setServerErrors((old) => (old[key] ? { ...old, [key]: '' } : old)); };
  useEffect(() => {
    if (registration) {
      // Password/OTP intentionally never copied into the shared draft.
      const { password, confirmPassword, otp, ...safeForm } = form;
      setDraft((old) => ({ ...old, form: safeForm, step }));
    }
  }, [form, step, registration, setDraft]);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = setTimeout(() => setSeconds((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [seconds]);
  const back = () => {
    if (busy) return;
    if (step > 0) { setStep(step - 1); setSubmitted(false); setError(''); setServerErrors({}); }
    else router.replace('/login');
  };
  useEffect(() => {
    if (!registration) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => listener.remove();
  });
  const vehicle = {
    type: form.type,
    make: form.make,
    model: form.model,
    color: form.color,
    year: Number(form.year),
    plateNumber: (form.plateNumber || '').toUpperCase(),
    seatingCapacity: VEHICLE_CAPACITY[form.type],
  };
  const errors = {};
  if (!registration) {
    if (!form.identifier.trim()) errors.identifier = 'requiredIdentifier';
    else if (!parseLoginIdentifier(form.identifier)) errors.identifier = 'invalidIdentifier';
    if (!form.password) errors.password = 'requiredPassword';
  } else if (step === 0) {
    if (!form.fullName.trim()) errors.fullName = 'requiredName';
    else if (form.fullName.trim().length < 2 || form.fullName.trim().length > 80) errors.fullName = 'invalidName';
    if (!form.email.trim()) errors.email = 'requiredEmail';
    else if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(form.email.trim()) || form.email.length > 254) errors.email = 'invalidEmail';
    if (!form.phone) errors.phone = 'requiredPhone';
    else if (!/^3\d{9}$/.test(form.phone)) errors.phone = 'invalidPhone';
  } else if (step === 1) {
    if (!form.otp) errors.otp = 'requiredCode';
    else if (!/^\d{6}$/.test(form.otp)) errors.otp = 'invalidCode';
  } else if (step === 2) {
    if (validateCnic(form.cnic)) errors.cnic = 'invalidCnic';
    if (validateLicense(form.licenseNumber)) errors.licenseNumber = 'invalidLicense';
  } else if (step === 3) {
    Object.keys(validateVehicle(vehicle)).forEach((key) => { errors[key] = key === 'year' ? 'invalidYear' : 'invalidVehicle'; });
    if (form.make.length > 40) errors.make = 'invalidVehicle';
    if (form.model.length > 40) errors.model = 'invalidVehicle';
    if (form.color.length > 30) errors.color = 'invalidVehicle';
  } else {
    if (validatePassword(form.password) || unescape(encodeURIComponent(form.password)).length > 72) errors.password = 'passwordRules';
    if (!form.confirmPassword || form.password !== form.confirmPassword) errors.confirmPassword = 'mismatch';
  }
  const run = async (resend = false) => {
    if (locked.current) return;
    setSubmitted(!resend);
    if (!resend && Object.keys(errors).length) return;
    locked.current = true; setBusy(true); setError(''); setErrorDetail(''); setNotice(''); setServerErrors({});
    try {
      if (!registration) {
        const result = await loginDriver({ ...parseLoginIdentifier(form.identifier), password: form.password });
        await authenticate(result); setForm({ identifier: '', password: '' }); router.replace('/home');
      } else if (resend || step === 0) {
        const result = resend ? await resendDriverOTP(form.email.trim().toLowerCase()) : await registerDriver({ fullName: form.fullName.trim(), email: form.email.trim().toLowerCase(), phone: `+92${form.phone}` });
        setStep(1); setSeconds(60); update('otp')(''); setNotice(result.deliveryMode === 'simulated' ? 'simulated' : resend ? 'sent' : '');
      } else if (step === 1) {
        const result = await verifyDriverOTP(form.email.trim().toLowerCase(), form.otp);
        setDraft((old) => ({ ...old, onboardingToken: result.onboardingToken })); setStep(2);
      } else if (step < 4) setStep(step + 1);
      else {
        const result = await completeDriverProfile({ onboardingToken: draft.onboardingToken, cnic: form.cnic, licenseNumber: form.licenseNumber.trim().toUpperCase(), vehicle, password: form.password, confirmPassword: form.confirmPassword });
        await authenticate(result); setForm(initial); router.replace('/verification');
      }
      setSubmitted(false);
    } catch (err) {
      const context = !registration ? 'login' : step === 1 ? 'otp' : 'registration';
      // Field problems go under the field; the rest in the notice above the form.
      const fieldError = (!resend && (step <= 1 || !registration)) ? fieldErrorKey(err, context) : null;
      if (fieldError) setServerErrors({ [fieldError.field]: fieldError.key });
      else {
        const key = errorKey(err, context);
        setError(key);
        setErrorDetail(key === 'serverError' && err.status && err.message ? err.message : '');
      }
      if (registration && step === 4 && (err.status === 401 || err.status === 403)) { setStep(1); setDraft((old) => ({ ...old, onboardingToken: null })); }
    } finally { locked.current = false; setBusy(false); }
  };
  const field = (key, label = key, props = {}) => <Field key={key} label={t(label)} value={form[key]} onChangeText={update(key)} error={submitted && errors[key] ? t(errors[key]) : serverErrors[key] ? t(serverErrors[key]) : ''} editable={!busy} {...props} />;
  const link = (label, path) => <Pressable accessibilityRole="link" onPress={() => router.replace(path)} disabled={busy} style={{ minHeight: 44, justifyContent: 'center' }}><Copy style={{ color: c.primary, fontFamily: 'DM_Sans_Bold' }}>{t(label)}</Copy></Pressable>;
  return <Page>
    <BrandHeader back={registration ? back : undefined} />
    {registration && <View style={{ marginBottom: 14 }}><Row style={{ justifyContent: 'space-between' }}><Copy small style={{ color: c.primary }}>{t(steps[step])}</Copy><Copy small muted>{t('step')} {step + 1} {t('of')} 5</Copy></Row><Row style={{ marginTop: 8, gap: 5 }}>{steps.map((key, i) => <View key={key} style={{ flex: 1, height: 4, borderRadius: 4, backgroundColor: i <= step ? c.primary : c.border }} />)}</Row></View>}
    <DriveArtwork compact={registration} variant={registration && [1, 2, 4].includes(step) ? 'review' : 'journey'} />
    <View style={{ marginTop: 14, marginBottom: 25 }}><Copy title>{t(registration ? titles[step] : 'welcome')}</Copy><Copy muted style={{ marginTop: 8 }}>{t(registration ? bodies[step] : 'welcomeBody')}</Copy></View>
    {!!error && <Notice error>{t(error)}{errorDetail ? `\n${t('serverSaid')}: ${errorDetail}` : ''}</Notice>}{!!notice && <Notice>{t(notice)}</Notice>}
    {!registration ? <>{field('identifier', 'identifier', { ltr: true, autoCapitalize: 'none', autoComplete: 'username', keyboardType: 'email-address', placeholder: 'you@example.com' })}{field('password', 'password', { secret: true, autoCapitalize: 'none', autoComplete: 'current-password', onSubmitEditing: () => run() })}</> : step === 0 ? <>
      {field('fullName', 'name', { autoComplete: 'name', maxLength: 80 })}{field('email', 'email', { ltr: true, keyboardType: 'email-address', autoCapitalize: 'none', autoComplete: 'email', maxLength: 254, placeholder: 'you@example.com' })}{field('phone', 'phone', { ltr: true, keyboardType: 'phone-pad', placeholder: '+92 3001234567', maxLength: 10, onChangeText: (v) => update('phone')(v.replace(/\D/g, '').replace(/^0/, '').slice(0, 10)) })}
    </> : step === 1 ? <>
      <Copy ltr small style={{ color: c.primary, marginBottom: 16 }}>{form.email}</Copy>{field('otp', 'code', { ltr: true, keyboardType: 'number-pad', autoComplete: 'one-time-code', textContentType: 'oneTimeCode', maxLength: 6, onChangeText: (v) => update('otp')(v.replace(/\D/g, '').slice(0, 6)) })}
      <Button secondary label={`${t('resend')}${seconds ? ` · ${seconds} ${t('seconds')}` : ''}`} disabled={seconds > 0 || busy} onPress={() => run(true)} />
    </> : step === 2 ? <>
      {field('cnic', 'cnic', { ltr: true, keyboardType: 'number-pad', maxLength: 15, placeholder: '00000-0000000-0', onChangeText: (v) => update('cnic')(formatCnic(v)) })}{field('licenseNumber', 'license', { ltr: true, autoCapitalize: 'characters', maxLength: 20 })}<Notice>{t('private')}</Notice>
    </> : step === 3 ? <>
      <Copy style={{ marginBottom: 10 }}>{t('type')}</Copy><Row style={{ gap: 8, marginBottom: 12 }}>{VEHICLE_TYPES.map((option) => <Pressable key={option.value} disabled={busy} accessibilityRole="radio" accessibilityState={{ selected: form.type === option.value }} accessibilityLabel={`${option.label} — ${option.capacity} Seater`} onPress={() => update('type')(option.value)} style={{ flex: 1, minHeight: 90, padding: 8, borderRadius: 18, borderWidth: 1.5, borderColor: form.type === option.value ? c.primary : c.border, backgroundColor: form.type === option.value ? c.primarySoft : c.white, alignItems: 'center', justifyContent: 'center' }}><DriveIcon name="vehicle" /><Copy small style={{ textAlign: 'center' }}>{option.label}</Copy><Copy small muted style={{ textAlign: 'center', marginTop: 4 }}>{option.capacity} Seater</Copy></Pressable>)}</Row>
      {form.type && <Card style={{ marginBottom: 12 }}><Copy small muted>{t('seatingCapacity')}</Copy><Copy style={{ fontFamily: 'DM_Sans_Bold', marginTop: 4 }}>{VEHICLE_CAPACITY[form.type]} passenger seats</Copy></Card>}
      {submitted && errors.type && <Notice error>{t(errors.type)}</Notice>}
      {['make', 'model', 'color', 'year', 'plateNumber'].map((key) => field(key, key === 'plateNumber' ? 'plate' : key, { ltr: ['year', 'plateNumber'].includes(key), keyboardType: key === 'year' ? 'number-pad' : 'default', maxLength: key === 'year' ? 4 : key === 'plateNumber' ? 15 : key === 'color' ? 30 : 40 }))}
    </> : <>
      {field('password', 'password', { secret: true, autoCapitalize: 'none', autoComplete: 'new-password' })}<Copy small muted style={{ marginBottom: 16 }}>{t('passwordRules')}</Copy>{field('confirmPassword', 'confirmPassword', { secret: true, autoCapitalize: 'none', autoComplete: 'new-password' })}
      <Card><Copy style={{ fontFamily: 'DM_Sans_Bold', marginBottom: 8 }}>{t('summary')}</Copy><Copy>{form.fullName}</Copy><Copy ltr small muted>{form.email}</Copy><Copy small>{form.make} {form.model} · {form.plateNumber}</Copy><Copy small muted>{t('pendingBody')}</Copy></Card>
    </>}
    <Button style={{ marginTop: 12 }} label={t(!registration ? 'login' : step === 0 ? 'sendCode' : step === 1 ? 'verify' : step === 4 ? 'submit' : 'continue')} busy={busy} onPress={() => run()} />
    <Row style={{ marginTop: 16, flexWrap: 'wrap', justifyContent: 'center', gap: 7 }}><Copy small muted>{t(registration ? 'hasAccount' : 'newAccount')}</Copy>{link(registration ? 'login' : 'signup', registration ? '/login' : '/register')}</Row>
    {!registration && <Row style={{ justifyContent: rtl ? 'flex-end' : 'flex-start', marginTop: 10 }}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent }} /><Copy small muted>{t('scheduleNote')}</Copy></Row>}
  </Page>;
}
