import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenColors as C } from '@/constants/colors';

export const unstable_settings = { initialRouteName: 'login' };

export default function AuthLayout() {
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: C.surface }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      onLayout={() => SplashScreen.hide()}
    >
      <Stack
        screenOptions={{ headerShown: false, statusBarStyle: 'dark', contentStyle: { backgroundColor: C.surface } }}
        screenLayout={({ children, route }) => (
          <SafeAreaView style={{ flex: 1 }} edges={route.name === 'login' ? ['left', 'right', 'bottom'] : undefined}>
            {children}
          </SafeAreaView>
        )}
      >
        <Stack.Screen name="login" options={{ statusBarStyle: 'light', contentStyle: { backgroundColor: C.background } }} />
      </Stack>
    </KeyboardAvoidingView>
  );
}
