import React, { useEffect, useState, useCallback } from 'react';
import { View, ActivityIndicator, Image, Text } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from "react-native-safe-area-context";
import { NavigationContainer } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import "./global.css";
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
import RiderStack from "./src/RiderScreen/Navigation/RiderStack";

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

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<ScreenName>('welcome');
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  // Central state for all rider onboarding data
  const [riderData, setRiderData] = useState({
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
  });

  const updateRiderData = (fields: Partial<typeof riderData>) => {
    setRiderData((prev) => ({ ...prev, ...fields }));
  };

  // Registration state
  const [phoneNumber, setPhoneNumber] = useState('');

  // Password Recovery states
  const [resetPhoneNumber, setResetPhoneNumber] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtpCode, setResetOtpCode] = useState('');

  const getNextRiderScreen = (user: any): ScreenName => {
  const rp = user?.rider_profile || {};

  // Check if core KYC/onboarding fields are still missing
  const hasBasicInfo = Boolean(rp?.residential_address);
  const hasIdentity = Boolean(rp?.nin_number);
  const hasEmergency = Boolean(rp?.emergency_full_name && rp?.emergency_phone_number);
  const hasPayout = Boolean(rp?.bank_name && rp?.account_number);

  if (!hasBasicInfo) return "onRiderInfo_1";
  if (!hasIdentity) return "NinVerification";
  if (!hasEmergency) return "EmergencyContact";
  if (!hasPayout) return "PayoutInformation";

  // Check backend approval status if your RiderProfile tracks it
  const status = String(
    rp?.verification_status || rp?.status || ""
  ).toUpperCase();

  if (status === "PENDING" || status === "UNDER_REVIEW" || status === "SUBMITTED") {
    return "UnderReview";
  }

  return "RiderStack";
};

 const restoreSession = useCallback(async (fallbackRole?: string) => {
  setIsBootstrapping(true);
  try {
    const token = await AsyncStorage.getItem("access_token");
    if (!token) {
      setCurrentScreen("welcome");
      return;
    }

    const res = await axiosInstance.get("auth/users/me/");
    const user = res.data;

    if (user?.phone_number) {
      setPhoneNumber(user.phone_number);
    }

    updateRiderData({
      firstName: user?.first_name || "",
      lastName: user?.last_name || "",
      email: user?.email || "",
      phone_number: user?.phone_number || "",
      residential_address: user?.rider_profile?.residential_address || "",
      nin_number: user?.rider_profile?.nin_number || "",
      vehicle_type: user?.rider_profile?.vehicle_type || "BICYCLE",
      plate_number: user?.rider_profile?.plate_number || "",
      vehicle_make: user?.rider_profile?.vehicle_make || "",
      vehicle_model: user?.rider_profile?.vehicle_model || "",
      vehicle_year: user?.rider_profile?.vehicle_year || "",
      vehicle_color: user?.rider_profile?.vehicle_color || "",
      emergency_full_name: user?.rider_profile?.emergency_full_name || "",
      emergency_phone_number: user?.rider_profile?.emergency_phone_number || "",
      emergency_relationship: user?.rider_profile?.emergency_relationship || "",
      bank_name: user?.rider_profile?.bank_name || "",
      account_number: user?.rider_profile?.account_number || "",
      account_name: user?.rider_profile?.account_name || "",
    });

    const role = (user?.role || fallbackRole || "CUSTOMER").toUpperCase();

    if (role === "RIDER") {
      setCurrentScreen(getNextRiderScreen(user));
    } else {
      setCurrentScreen("customerHome");
    }
  } catch (error: any) {
    const statusCode = error?.response?.status;
    if (statusCode === 401) {
      await AsyncStorage.multiRemove(["access_token", "refresh_token"]);
      setCurrentScreen("welcome");
    } else {
      const token = await AsyncStorage.getItem("access_token");
      if (token) {
        const normalized = (fallbackRole || "").toUpperCase();
        setCurrentScreen(normalized === "RIDER" ? "onRiderInfo_1" : "customerHome");
      } else {
        setCurrentScreen("welcome");
      }
    }
  } finally {
    setIsBootstrapping(false);
  }
}, []);


  const handleLogout = useCallback(async () => {
  try {
    await AsyncStorage.multiRemove(["access_token", "refresh_token"]);
  } catch (err) {
    console.log("Logout cleanup error:", err);
  }

  setPhoneNumber("");
  setRiderData({
    firstName: "",
    lastName: "",
    phone_number: "",
    email: "",
    residential_address: "",
    nin_number: "",
    nin_cardUri: "",
    live_selfieUri: "",
    vehicle_type: "BICYCLE",
    plate_number: "",
    vehicle_make: "",
    vehicle_model: "",
    vehicle_year: "",
    vehicle_color: "",
    emergency_full_name: "",
    emergency_phone_number: "",
    emergency_relationship: "",
    bank_name: "",
    account_number: "",
    account_name: "",
  });
  setCurrentScreen("welcome");
}, []);
  
const handleSwitchToCustomer = useCallback(() => {
  setCurrentScreen("customerHome");
}, []);

const handleSwitchToRider = useCallback(async () => {
  try {
    const res = await axiosInstance.get("auth/users/me/");
    const user = res.data || {};
    const rp = user.rider_profile || {};

    if (user?.phone_number) {
      setPhoneNumber(user.phone_number);
    }

    updateRiderData({
      firstName: user?.first_name || riderData.firstName || "",
      lastName: user?.last_name || riderData.lastName || "",
      email: user?.email || riderData.email || "",
      phone_number: user?.phone_number || phoneNumber || riderData.phone_number || "",
      residential_address: rp.residential_address || "",
      nin_number: rp.nin_number || "",
      vehicle_type: rp.vehicle_type || "BICYCLE",
      plate_number: rp.plate_number || "",
      vehicle_make: rp.vehicle_make || "",
      vehicle_model: rp.vehicle_model || "",
      vehicle_year: rp.vehicle_year || "",
      vehicle_color: rp.vehicle_color || "",
      emergency_full_name: rp.emergency_full_name || "",
      emergency_phone_number: rp.emergency_phone_number || "",
      emergency_relationship: rp.emergency_relationship || "",
      bank_name: rp.bank_name || "",
      account_number: rp.account_number || "",
      account_name: rp.account_name || "",
    });

    const hasExistingRiderData = Boolean(
      (user?.role || "").toUpperCase() === "RIDER" ||
        rp?.id ||
        rp?.nin_number ||
        rp?.vehicle_type ||
        rp?.plate_number ||
        rp?.bank_name ||
        riderData.nin_number ||
        riderData.plate_number ||
        riderData.bank_name
    );

    if (hasExistingRiderData) {
      setCurrentScreen("RiderStack");
    } else {
      setCurrentScreen("onRiderInfo_1");
    }
  } catch (error) {
    const hasLocalRiderData = Boolean(
      riderData.nin_number || riderData.plate_number || riderData.bank_name
    );
    setCurrentScreen(hasLocalRiderData ? "RiderStack" : "onRiderInfo_1");
  }
}, [phoneNumber, riderData]);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  if (isBootstrapping) {
    return (
      <SafeAreaProvider>
        <View className="flex-1 bg-[#F8FCFE] items-center justify-center">
          <Image
            source={require("./assets/codaexpress-logo.png")}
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

        {/* WELCOME */}
        {currentScreen === 'welcome' && (
          <WelcomeScreen
            onGetStarted={() => setCurrentScreen('login')}
          />
        )}

        {/* PHONE SIGNUP / LOGIN LOOKUP */}
        {currentScreen === 'login' && (
          <LoginScreen
            onBack={() => setCurrentScreen('welcome')}
            onOtpSent={(phone) => {
              setPhoneNumber(phone);
              setCurrentScreen('otp');
            }}
          />
        )}

        {/* REGISTRATION OTP VERIFICATION */}
        {currentScreen === 'otp' && (
          <VerifyOTPScreen
            phoneNumber={phoneNumber}
            onBack={() => setCurrentScreen('login')}
            onVerified={() => setCurrentScreen('role')}
          />
        )}

        {/* ROLE SELECTION */}
        {currentScreen === 'role' && (
          <RoleSelectionScreen
            phoneNumber={phoneNumber}
            onBack={() => setCurrentScreen('otp')}
            onCustomer={() => setCurrentScreen('customerSignup')}
            onRider={() => setCurrentScreen('riderSignup')}
          />
        )}

        {/* CUSTOMER SIGNUP */}
        {currentScreen === 'customerSignup' && (
          <CustomerSignupScreen
            phoneNumber={phoneNumber}
            onBack={() => setCurrentScreen('role')}
            onLogin={() => setCurrentScreen('Login')}
          />
        )}

        {/* RIDER SIGNUP */}
        {/* {currentScreen === 'riderSignup' && (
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
              await restoreSession('RIDER');
              setCurrentScreen('onRiderInfo_1');
            }}
          />
        )} */}
        {/* RIDER SIGNUP */}
{currentScreen === "riderSignup" && (
  <RiderSignupScreen
    phoneNumber={phoneNumber}
    onBack={() => setCurrentScreen("role")}
    onLogin={() => setCurrentScreen("Login")}
    onSignupSuccess={async (userDetails) => {
      updateRiderData({
        firstName: userDetails.firstName,
        lastName: userDetails.lastName,
        email: userDetails.email,
        phone_number: phoneNumber,
      });

      const token = await AsyncStorage.getItem("access_token");
      if (token) {
        setCurrentScreen("onRiderInfo_1");
      } else {
        setCurrentScreen("Login");
      }
    }}
  />
)}
        {/* LOGIN */}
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

        {/* FORGOT PASSWORD - STEP 1 */}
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

        {/* FORGOT PASSWORD - STEP 2 */}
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

        {/* FORGOT PASSWORD - STEP 3 */}
        {currentScreen === 'resetConfirm' && (
          <ResetPasswordConfirmScreen
            identifier={resetPhoneNumber || resetEmail}
            otpCode={resetOtpCode}
            onBack={() => setCurrentScreen('resetOtp')}
            onSuccess={() => setCurrentScreen('Login')}
          />
        )}

        {/* CUSTOMER HOME / TABS
        {currentScreen === "customerHome" && (
          
          <CustomerTabs onLogout={handleLogout} />
        )} */}

        {/* CUSTOMER HOME / TABS */}
        {currentScreen === "customerHome" && (
          <CustomerTabs
            onSwitchToRider={handleSwitchToRider}
            onLogout={handleLogout}
          />
        )}

        {/* RIDER HOME */}
        {currentScreen === 'RiderScreen1' && (
          <RiderScreen1
            onRiderinfo_1={() => setCurrentScreen('onRiderInfo_1')}
          />
        )}

        {/* RIDER INFO STEP 1 */}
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

        {/* NIN VERIFICATION */}
        {currentScreen === 'NinVerification' && (
          <NinVerification
            onBack={() => setCurrentScreen('onRiderInfo_1')}
            onNext={(ninData) => {
              updateRiderData(ninData);
              setCurrentScreen('onRiderInfo_2');
            }}
          />
        )}

        {currentScreen === "onRiderInfo_2" && (
          <RiderInfo_2
            onBack={() => setCurrentScreen("onRiderInfo_1")}
            onNext={(vehicle) => {
              if (vehicle === "bicycle") {
                setCurrentScreen("EmergencyContact");
              } else if (vehicle === "motorcycle") {
                setCurrentScreen("MotorcycleSection");
              } else if (vehicle === "car") {
                setCurrentScreen("CarSection");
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

        {/* REVIEW APPLICATION & SUBMIT */}
        {currentScreen === "ReviewApplication" && (
          <ReviewApplication
            onBack={() => setCurrentScreen("PayoutInformation")}
            onEditPersonal={() => setCurrentScreen("onRiderInfo_1")}
            onEditIdentity={() => setCurrentScreen("NinVerification")}
            onEditVehicle={() => setCurrentScreen("onRiderInfo_2")}
            onEditDocuments={() => setCurrentScreen("NinVerification")}
            onEditEmergency={() => setCurrentScreen("EmergencyContact")}
            onEditPayout={() => setCurrentScreen("PayoutInformation")}
            onSubmitSuccess={() => setCurrentScreen("ApplicationSubmitted")}
          />
        )}

        {currentScreen === 'ApplicationSubmitted' && (
          <ApplicationSubmitted
            onNext={() => setCurrentScreen('UnderReview')}
          />
        )}

        {currentScreen === 'UnderReview' && (
          <UnderReview
            onBack={() => setCurrentScreen('ApplicationSubmitted')}
            onNext={() => setCurrentScreen('Approved')}
          />
        )}

        {currentScreen === 'Approved' && (
          <Approved
            onNext={() => setCurrentScreen('RiderStack')}
          />
        )}

       {/* RIDER MAIN STACK (TABS + ACTIVE ORDER MODAL) */}
        {/* {currentScreen === 'RiderStack' && (
          <RiderStack onLogout={handleLogout} />
        )} */}

        {/* RIDER MAIN STACK (TABS + ACTIVE ORDER MODAL) */}
        {currentScreen === "RiderStack" && (
          <RiderStack
            onSwitchToCustomer={handleSwitchToCustomer}
            onLogout={handleLogout}
          />
        )}
        
      </NavigationContainer>
    </SafeAreaProvider>
  );
}