import { Platform } from 'react-native';
import { supabase } from './supabase';
import type { ClientDeviceEvidence } from './deviceIntegrity';

export type AndroidAttestationProof = { challengeId: string; token: string } | null;
let preparedProject: string | null = null;
export async function prepareAndroidAttestation(purpose: string, binding: string, credential: string,
 deviceEvidence: ClientDeviceEvidence, accessToken?: string): Promise<AndroidAttestationProof> {
  if (Platform.OS!=='android') return null;
  if (!supabase) throw new Error('Device verification is not configured.');
  const policy=await supabase.rpc('get_device_attestation_policy');
  if (policy.error || !policy.data || !['off','required'].includes(policy.data.android_mode)) throw new Error('Device verification is unavailable. Please try again.');
  if (policy.data.android_mode==='off') return null;
  const response=await supabase.functions.invoke('device-attestation',{
    body:{operation:'challenge',purpose,binding,credential,deviceEvidence},
    ...(accessToken ? {headers:{Authorization:`Bearer ${accessToken}`}} : {})
  });
  if (response.error || !response.data || response.data.mode!=='required' || typeof response.data.challenge_id!=='string' ||
    typeof response.data.request_hash!=='string' || !/^[a-f0-9]{64}$/.test(response.data.request_hash) ||
    typeof response.data.cloud_project_number!=='string' || !/^[0-9]{6,30}$/.test(response.data.cloud_project_number))
    throw new Error('Device check could not start. Sign in again or retry shortly.');
  try {
    // Lazy native import keeps an explicitly unenforced Expo Go/dev session usable.
    const integrity=await import('@expo/app-integrity');
    if (preparedProject!==response.data.cloud_project_number) {
      await integrity.prepareIntegrityTokenProviderAsync(response.data.cloud_project_number);
      preparedProject=response.data.cloud_project_number;
    }
    const token=await integrity.requestIntegrityCheckAsync(response.data.request_hash);
    return {challengeId:response.data.challenge_id,token};
  } catch {
    preparedProject=null;
    throw new Error('Device verification failed. Use the current Pulse app installed from Google Play and try again.');
  }
}
