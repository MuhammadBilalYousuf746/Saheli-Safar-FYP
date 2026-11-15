import React from 'react';
import { Redirect } from 'expo-router';
import { useDriver } from '../features/auth/context/DriverProvider';
export default function Index() { const { session } = useDriver(); return <Redirect href={session ? '/home' : '/login'} />; }
