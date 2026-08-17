import { useContext } from 'react';
import { EnergyContext, type EnergyContextValue } from './EnergyContext';

export function useEnergy(): EnergyContextValue {
  const ctx = useContext(EnergyContext);
  if (!ctx) {
    throw new Error('useEnergy must be used within EnergyProvider');
  }
  return ctx;
}
