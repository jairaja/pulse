import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

export type VotingPolicy = { guestVotingEnabled: boolean; message: string };
export async function fetchVotingPolicy(): Promise<VotingPolicy> {
  if (!supabase) throw new Error('Voting policy is unavailable. Please try again.');
  const { data, error } = await supabase.rpc('get_voting_policy');
  if (error || !data || typeof data.guest_voting_enabled !== 'boolean' || typeof data.message !== 'string') {
    throw new Error('Voting policy is unavailable. Please try again.');
  }
  return { guestVotingEnabled: data.guest_voting_enabled, message: data.message };
}
export function useVotingPolicy() {
  return useQuery({ queryKey: ['pulse', 'voting-policy'], queryFn: fetchVotingPolicy,
    staleTime: 10_000, refetchInterval: 30_000, refetchOnMount: 'always', meta: { persist: false } });
}
