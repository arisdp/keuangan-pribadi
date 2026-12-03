import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, signOut, Auth } from 'firebase/auth';
import { UserFinancialData, User } from './types';
import { logger } from './utils/logger';
import { exchangeGoogleSessionPostgres } from './apiClient';

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;

async function getFirebaseAuth(): Promise<Auth> {
  if (firebaseAuth) return firebaseAuth;

  let config: Record<string, string | undefined> | null = null;

  try {
    const res = await fetch('/api/firebase-config');
    if (res.ok) {
      const data = await res.json();
      if (data?.configured && data?.config?.apiKey) {
        config = data.config;
      }
    }
  } catch {
    // Fallback to Vite env vars if API endpoint is unavailable
  }

  const viteEnv = (import.meta as any)?.env as Record<string, string | undefined> | undefined;
  if (!config && viteEnv?.VITE_FIREBASE_API_KEY) {
    config = {
      apiKey: viteEnv.VITE_FIREBASE_API_KEY,
      authDomain: viteEnv.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: viteEnv.VITE_FIREBASE_PROJECT_ID,
      storageBucket: viteEnv.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: viteEnv.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: viteEnv.VITE_FIREBASE_APP_ID,
    };
  }

  if (!config || !config.apiKey) {
    throw new Error('Konfigurasi Firebase belum diatur di environment server (.env: FIREBASE_API_KEY, dll).');
  }

  firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(config);
  firebaseAuth = getAuth(firebaseApp);
  return firebaseAuth;
}

let accessToken: string | null = null;
let spreadsheetId: string | null = null;

export function loadGoogleIdentityServices(): Promise<void> {
  return Promise.resolve();
}

export async function loginWithGoogleSheets(): Promise<User> {
  const auth = await getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/spreadsheets');
  provider.addScope('https://www.googleapis.com/auth/drive.file');

  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan token akses dari Google Auth.');
    }
    accessToken = credential.accessToken;

    // Exchange verified Google OAuth access token for a signed HttpOnly server session cookie
    const sessionRes = await exchangeGoogleSessionPostgres(credential.accessToken);
    const verifiedUser = sessionRes.user;

    return {
      uid: verifiedUser.id,
      username: verifiedUser.username || result.user.email || 'user@example.com',
      fullName: verifiedUser.fullName || result.user.displayName || 'Pengguna Google',
      isPremium: true
    };
  } catch (error: any) {
    logger.error('Firebase sign-in failed', { code: error?.code || 'AUTH_ERR' });
    throw new Error(error?.code === 'auth/unauthorized-domain'
      ? 'auth/unauthorized-domain'
      : 'Gagal login melalui Google Auth. Silakan coba lagi.');
  }
}

export function logoutGoogleSheets() {
  if (firebaseAuth) {
    signOut(firebaseAuth).catch((err: any) =>
      logger.error('Firebase sign-out failed', { code: err?.code || 'SIGNOUT_ERR' })
    );
  }
  accessToken = null;
  spreadsheetId = null;
}

export function isGoogleSheetsSyncActive(): boolean {
  return accessToken !== null;
}

// Find or create spreadsheet
async function getSpreadsheetId(): Promise<string> {
  if (spreadsheetId) return spreadsheetId;
  if (!accessToken) throw new Error("Not authenticated with Google Workspace");

  // Search for existing file
  const query = encodeURIComponent("name = 'Nusantara Wealth Data' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false");
  const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const searchData = await searchRes.json();

  if (searchData.files && searchData.files.length > 0) {
    spreadsheetId = searchData.files[0].id;
    return spreadsheetId!;
  }

  // Create new spreadsheet
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      properties: {
        title: 'Nusantara Wealth Data'
      },
      sheets: [
        {
          properties: {
            title: 'Sheet1'
          }
        }
      ]
    })
  });
  const createData = await createRes.json();
  spreadsheetId = createData.spreadsheetId;
  return spreadsheetId!;
}

export async function uploadFinancesToSheets(data: UserFinancialData): Promise<void> {
  if (!accessToken) return;
  const sheetId = await getSpreadsheetId();

  // Store the JSON data in chunks to avoid the 50,000 character limit per cell
  const jsonString = JSON.stringify({
    ...data,
    updatedAt: new Date().toISOString()
  });

  // Chunk string into 40,000 character pieces
  const chunkSize = 40000;
  const chunks = [];
  for (let i = 0; i < jsonString.length; i += chunkSize) {
    chunks.push([jsonString.slice(i, i + chunkSize)]);
  }

  // Clear previous data first in case the new data is smaller
  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A:A:clear`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A1?valueInputOption=RAW`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      range: 'Sheet1!A1',
      majorDimension: 'ROWS',
      values: chunks
    })
  });
}

export async function downloadFinancesFromSheets(): Promise<UserFinancialData | null> {
  if (!accessToken) return null;
  const sheetId = await getSpreadsheetId();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A:A`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const data = await res.json();

  if (data.values && data.values.length > 0) {
    try {
      // Reassemble chunks
      const fullJsonString = data.values.map((row: string[]) => row[0]).join('');
      const parsedData = JSON.parse(fullJsonString);
      // Remove updatedAt wrapper
      delete parsedData.updatedAt;
      return parsedData as UserFinancialData;
    } catch {
      logger.error('Failed to parse synced spreadsheet data');
      return null;
    }
  }
  return null;
}
