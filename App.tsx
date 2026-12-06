import React, { useEffect, useState, useCallback } from 'react';
import { View, ActivityIndicator, Image, Text } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import './global.css';
import axiosInstance from './src/api/client';

// Screens
import LoginScreen from './src/screens/LoginScreen';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import VerifyOTPScreen from './src/screens/VerifyOTPScreen';
import RoleSelectionScreen from './src/screens/RoleSelectionScreen';
import CustomerSignupScreen from './src/screens/CustomerSignupScreen';
import RiderSignupScreen from './src/screens/RiderSignupScreen';
import Login from './src/screens/Login';
import RiderScreen1 from './src/screens/RiderScreen1';

import RiderInfo_1 from './src/RiderUnboading/RiderInfo_1';
import RiderInfo_2 from './src/RiderUnboading/RiderInfo_2';
import MotorcycleSection from './src/RiderUnboading/MotocycleSection';
import CarSection from './src/RiderUnboading/CarSection';
import EmergencyContact from './src/RiderUnboading/EmergencyContact';
import PayoutInformation from './src/RiderUnboading/PayoutInformation';
import ReviewApplication from './src/RiderUnboading/ReviewApplication';
import Approved from './src/RiderUnboading/Approved';
import UnderReview from './src/RiderUnboading/UnderReview';
import ApplicationSubmitted from './src/RiderUnboading/ApplicationSubmitted';
import NinVerification from './src/RiderUnboading/NinVerification';
import CustomerTabs from './src/CustormerScreen/Navigation/CustomerTabs';
import RiderStack from './src/RiderScreen/Navigation/RiderStack';

// Forgot Password Flow Screens
import ForgotPasswordScreen from './src/screens/ForgotPasswordScreen';
import ResetOTPScreen from './src/screens/ResetOTPScreen';
import ResetPasswordConfirmScreen from './src/screens/ResetPasswordConfirmScreen';

type ScreenName =
  | 'welcome'
  | 'login'
  | 'otp'
  | 'role'
  | 'customerSignup'
  | 'riderSignup'
  | 'Login'
  | 'customerHome'
  | 'RiderScreen1'
  | 'forgotPassword'
  | 'resetOtp'
  | 'resetConfirm'
  | 'onRiderInfo_1'
  | 'onRiderInfo_2'
  | 'MotorcycleSection'
  | 'CarSection'
  | 'EmergencyContact'
  | 'PayoutInformation'
  | 'ReviewApplication'
  | 'UnderReview'
  | 'Approved'
  | 'ApplicationSubmitted'
  | 'NinVerification'
  | 'CustomerTabs'
  | 'RiderStack';

const INITIAL_RIDER_DATA = {
  firstName: '',
  lastName: '',
  phone_number: '',
  email: '',
  residential_address: '',
  nin_number: '',
  nin_cardUri: '',
  live_selfieUri: '',
  vehicle_type: 'BICYCLE',
  plate_number: '',
  vehicle_make: '',
  vehicle_model: '',
  vehicle_year: '',
  vehicle_color: '',
  emergency_full_name: '',
  emergency_phone_number: '',
  emergency_relationship: '',
  bank_name: '',
  account_number: '',
  account_name: '',
};

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<ScreenName>('welcome');
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  const [riderData, setRiderData] = useState(INITIAL_RIDER_DATA);
  const [phoneNumber, setPhoneNumber] = useState('');

  const [resetPhoneNumber, setResetPhoneNumber] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtpCode, setResetOtpCode] = useState('');

  const updateRiderData = useCallback((fields: Partial<typeof INITIAL_RIDER_DATA>) => {
    setRiderData((prev) => ({ ...prev, ...fields }));
  }, []);

  const resolveRiderDestination = useCallback((user: any): ScreenName => {
    const rp = user?.rider_profile || {};
    const status = String(
      rp?.verification_status || (rp?.is_approved ? 'APPROVED' : '')
    ).toUpperCase();

    if (status === 'APPROVED') {
      return 'RiderStack';
    }

    if (
      status === 'UNDER_REVIEW' ||
      status === 'NEEDS_CORRECTION' ||
      status === 'REJECTED' ||
      status === 'SUBMITTED'
    ) {
      return 'UnderReview';
    }

    const hasBasicInfo = Boolean(rp?.residential_address);
    const hasIdentity = Boolean(rp?.nin_number);
    const hasEmergency = Boolean(
      rp?.emergency_full_name && rp?.emergency_phone_number
    );
    const hasPayout = Boolean(rp?.bank_name && rp?.account_number);

    if (!hasBasicInfo) return 'onRiderInfo_1';
    if (!hasIdentity) return 'NinVerification';
    if (!hasEmergency) return 'EmergencyContact';
    if (!hasPayout) return 'PayoutInformation';

    return 'UnderReview';
  }, []);

  const syncUserAndRiderState = useCallback(
    (user: any) => {
      if (user?.phone_number) {
        setPhoneNumber(user.phone_number);
      }

      const rp = user?.rider_profile || {};
      updateRiderData({
        firstName: user?.first_name || '',
        lastName: user?.last_name || '',
        email: user?.email || '',
        phone_number: user?.phone_number || '',
        residential_address: rp?.residential_address || '',
        nin_number: rp?.nin_number || '',
        vehicle_type: rp?.vehicle_type || 'BICYCLE',
        plate_number: rp?.plate_number || '',
        vehicle_make: rp?.vehicle_make || '',
        vehicle_model: rp?.vehicle_model || '',
        vehicle_year: rp?.vehicle_year ? String(rp.vehicle_year) : '',
        vehicle_color: rp?.vehicle_color || '',
        emergency_full_name: rp?.emergency_full_name || '',
        emergency_phone_number: rp?.emergency_phone_number || '',
        emergency_relationship: rp?.emergency_relationship || '',
        bank_name: rp?.bank_name || '',
        account_number: rp?.account_number || '',
        account_name: rp?.account_name || '',
      });
    },
    [updateRiderData]
  );

  const restoreSession = useCallback(
    async (fallbackRole?: string) => {
      setIsBootstrapping(true);
      try {
        const token = await AsyncStorage.getItem('access_token');
        if (!token) {
          setCurrentScreen('welcome');
          return;
        }

        const res = await axiosInstance.get('auth/users/me/', { timeout: 10000 });
        const user = res.data || {};
        syncUserAndRiderState(user);

        const role = String(user?.role || fallbackRole || 'CUSTOMER').toUpperCase();

        if (role === 'RIDER') {
          setCurrentScreen(resolveRiderDestination(user));
        } else {
          setCurrentScreen('customerHome');
        }
      } catch (error: any) {
        const statusCode = error?.response?.status;
        if (statusCode === 401) {
          await AsyncStorage.multiRemove(['access_token', 'refresh_token']);
          setCurrentScreen('welcome');
        } else {
          const token = await AsyncStorage.getItem('access_token');
          if (token) {
            const normalized = String(fallbackRole || '').toUpperCase();
            setCurrentScreen(
              normalized === 'RIDER' ? 'UnderReview' : 'customerHome'
            );
          } else {
            setCurrentScreen('welcome');
          }
        }
      } finally {
        setIsBootstrapping(false);
      }
    },
    [resolveRiderDestination, syncUserAndRiderState]
  );

  const handleLogout = useCallback(async () => {
    try {
      await AsyncStorage.multiRemove(['access_token', 'refresh_token']);
    } catch (err) {
      console.log('Logout cleanup error:', err);
    }

    setPhoneNumber('');
    setRiderData(INITIAL_RIDER_DATA);
    setCurrentScreen('welcome');
  }, []);

  const handleSwitchToCustomer = useCallback(() => {
    setCurrentScreen('customerHome');
  }, []);

  const handleSwitchToRider = useCallback(async () => {
    try {
      const res = await axiosInstance.get('auth/users/me/', { timeout: 10000 });
      const user = res.data || {};
      syncUserAndRiderState(user);
      setCurrentScreen(resolveRiderDestination(user));
    } catch {
      setCurrentScreen('onRiderInfo_1');
    }
  }, [resolveRiderDestination, syncUserAndRiderState]);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  if (isBootstrapping) {
    return (
      <SafeAreaProvider>
        <View className="flex-1 bg-[#F8FCFE] items-center justify-center">
          <Image
            source={require('./assets/codaexpress-logo.png')}
            className="w-16 h-16 mb-3"
            resizeMode="contain"
          />
          <ActivityIndicator size="large" color="#00C2D1" />
          <Text className="text-[#91A9C1] text-xs font-semibold mt-3">
            Loading CodaExpress...
          </Text>
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <StatusBar style="light" backgroundColor="#030712" />

        {currentScreen === 'welcome' && (
          <WelcomeScreen onGetStarted={() => setCurrentScreen('login')} />
        )}

        {currentScreen === 'login' && (
          <LoginScreen
            onBack={() => setCurrentScreen('welcome')}
            onOtpSent={(phone) => {
              setPhoneNumber(phone);
              setCurrentScreen('otp');
            }}
          />
        )}

        {currentScreen === 'otp' && (
          <VerifyOTPScreen
            phoneNumber={phoneNumber}
            onBack={() => setCurrentScreen('login')}
            onVerified={() => setCurrentScreen('role')}
          />
        )}

        {currentScreen === 'role' && (
          <RoleSelectionScreen
            phoneNumber={phoneNumber}
            onBack={() => setCurrentScreen('otp')}
            onCustomer={() => setCurrentScreen('customerSignup')}
            onRider={() => setCurrentScreen('riderSignup')}
          />
        )}

        {currentScreen === 'customerSignup' && (
          <CustomerSignupScreen
            phoneNumber={phoneNumber}
            onBack={() => setCurrentScreen('role')}
            onLogin={() => setCurrentScreen('Login')}
          />
        )}

        {currentScreen === 'riderSignup' && (
          <RiderSignupScreen
            phoneNumber={phoneNumber}
            onBack={() => setCurrentScreen('role')}
            onLogin={() => setCurrentScreen('Login')}
            onSignupSuccess={async (userDetails) => {
              updateRiderData({
                firstName: userDetails.firstName,
                lastName: userDetails.lastName,
                email: userDetails.email,
                phone_number: phoneNumber,
              });

              const token = await AsyncStorage.getItem('access_token');
              if (token) {
                setCurrentScreen('onRiderInfo_1');
              } else {
                setCurrentScreen('Login');
              }
            }}
          />
        )}

        {currentScreen === 'Login' && (
          <Login
            phoneNumber={phoneNumber}
            onBack={() => setCurrentScreen('role')}
            onSignUp={() => setCurrentScreen('role')}
            onForgotPassword={() => setCurrentScreen('forgotPassword')}
            onLogin={async (role) => {
              await restoreSession(role);
            }}
          />
        )}

        {currentScreen === 'forgotPassword' && (
          <ForgotPasswordScreen
            onBack={() => setCurrentScreen('Login')}
            onOtpSent={(ph, em) => {
              setResetPhoneNumber(ph);
              setResetEmail(em);
              setCurrentScreen('resetOtp');
            }}
          />
        )}

        {currentScreen === 'resetOtp' && (
          <ResetOTPScreen
            phoneNumber={resetPhoneNumber}
            email={resetEmail}
            onBack={() => setCurrentScreen('forgotPassword')}
            onVerified={(code) => {
              setResetOtpCode(code);
              setCurrentScreen('resetConfirm');
            }}
          />
        )}

        {currentScreen === 'resetConfirm' && (
          <ResetPasswordConfirmScreen
            identifier={resetPhoneNumber || resetEmail}
            otpCode={resetOtpCode}
            onBack={() => setCurrentScreen('resetOtp')}
            onSuccess={() => setCurrentScreen('Login')}
          />
        )}

        {currentScreen === 'customerHome' && (
          <CustomerTabs
            onSwitchToRider={handleSwitchToRider}
            onLogout={handleLogout}
          />
        )}

        {currentScreen === 'RiderScreen1' && (
          <RiderScreen1
            onRiderinfo_1={() => setCurrentScreen('onRiderInfo_1')}
          />
        )}

        {currentScreen === 'onRiderInfo_1' && (
          <RiderInfo_1
            firstName={riderData.firstName}
            lastName={riderData.lastName}
            phoneNumber={phoneNumber || riderData.phone_number}
            email={riderData.email}
            onBack={() => setCurrentScreen('RiderScreen1')}
            onNext={(data) => {
              updateRiderData(data);
              setCurrentScreen('NinVerification');
            }}
          />
        )}

        {currentScreen === 'NinVerification' && (
          <NinVerification
            onBack={() => setCurrentScreen('onRiderInfo_1')}
            onNext={(ninData) => {
              updateRiderData(ninData);
              setCurrentScreen('onRiderInfo_2');
            }}
          />
        )}

        {currentScreen === 'onRiderInfo_2' && (
          <RiderInfo_2
            onBack={() => setCurrentScreen('onRiderInfo_1')}
            onNext={(vehicle) => {
              if (vehicle === 'bicycle') {
                setCurrentScreen('EmergencyContact');
              } else if (vehicle === 'motorcycle') {
                setCurrentScreen('MotorcycleSection');
              } else if (vehicle === 'car') {
                setCurrentScreen('CarSection');
              }
            }}
          />
        )}

        {currentScreen === 'MotorcycleSection' && (
          <MotorcycleSection
            onBack={() => setCurrentScreen('onRiderInfo_2')}
            onNext={() => setCurrentScreen('EmergencyContact')}
          />
        )}

        {currentScreen === 'CarSection' && (
          <CarSection
            onBack={() => setCurrentScreen('onRiderInfo_2')}
            onNext={() => setCurrentScreen('EmergencyContact')}
          />
        )}

        {currentScreen === 'EmergencyContact' && (
          <EmergencyContact
            onBack={() => setCurrentScreen('onRiderInfo_2')}
            onNext={() => setCurrentScreen('PayoutInformation')}
          />
        )}

        {currentScreen === 'PayoutInformation' && (
          <PayoutInformation
            onBack={() => setCurrentScreen('onRiderInfo_2')}
            onNext={() => setCurrentScreen('ReviewApplication')}
          />
        )}

        {currentScreen === 'ReviewApplication' && (
          <ReviewApplication
            onBack={() => setCurrentScreen('PayoutInformation')}
            onEditPersonal={() => setCurrentScreen('onRiderInfo_1')}
            onEditIdentity={() => setCurrentScreen('NinVerification')}
            onEditVehicle={() => setCurrentScreen('onRiderInfo_2')}
            onEditDocuments={() => setCurrentScreen('NinVerification')}
            onEditEmergency={() => setCurrentScreen('EmergencyContact')}
            onEditPayout={() => setCurrentScreen('PayoutInformation')}
            onSubmitSuccess={() => setCurrentScreen('ApplicationSubmitted')}
          />
        )}

        {currentScreen === 'ApplicationSubmitted' && (
          <ApplicationSubmitted
            riderName={riderData.firstName}
            onNext={() => setCurrentScreen('UnderReview')}
          />
        )}

        {currentScreen === 'UnderReview' && (
          <UnderReview
            onBack={() => setCurrentScreen('ApplicationSubmitted')}
            onNext={() => setCurrentScreen('Approved')}
            onReupload={() => setCurrentScreen('NinVerification')}
            onSwitchToCustomer={handleSwitchToCustomer}
          />
        )}

        {currentScreen === 'Approved' && (
          <Approved onNext={() => setCurrentScreen('RiderStack')} />
        )}

        {currentScreen === 'RiderStack' && (
          <RiderStack
            onSwitchToCustomer={handleSwitchToCustomer}
            onLogout={handleLogout}
          />
        )}
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
