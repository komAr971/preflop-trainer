import type { FirebaseOptions } from 'firebase/app'

/**
 * Web config of the Firebase project (Console → Project settings → Your apps).
 * These keys are public by design: access is guarded by the Firestore security rules (firestore.rules).
 * Written by scripts/firebase-setup.sh.
 */
export const firebaseConfig: FirebaseOptions | null = {
  apiKey: 'AIzaSyC8h-6u5XTBroDXHV5czcy6J50K-E2xUDA',
  authDomain: 'preflop-trainer-c1851.firebaseapp.com',
  projectId: 'preflop-trainer-c1851',
  messagingSenderId: '1047355602096',
  appId: '1:1047355602096:web:340a18bc3827523e3db775',
}
