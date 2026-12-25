import omeprazole from '../../samples/omeprazole-sulfide.csv?raw';
import resveratrol from '../../samples/resveratrol-solvents.csv?raw';
import resveratrolMix from '../../samples/resveratrol-pg-water.csv?raw';
import salicylic from '../../samples/salicylic-acid-2-propanol-eg.csv?raw';

export interface Sample {
  id: string;
  label: string;
  text: string;
  mode: 'pure' | 'mixture';
  Tm: string;
  source: string;
  url: string;
}
export const SAMPLES: Sample[] = [
  { id: 'omeprazole', label: 'Omeprazole sulfide, 8 solvents', text: omeprazole, mode: 'pure', Tm: '392.15', source: 'Li et al., J. Solution Chem. 2013, 42, 2342 (CC BY)', url: 'https://doi.org/10.1007/s10953-013-0110-y' },
  { id: 'resveratrol', label: 'Resveratrol, 6 solvents', text: resveratrol, mode: 'pure', Tm: '', source: 'Ghazwani et al., Molecules 2021, 26, 3091 (CC BY)', url: 'https://doi.org/10.3390/molecules26113091' },
  { id: 'resveratrol-mix', label: 'Resveratrol, propylene glycol + water', text: resveratrolMix, mode: 'mixture', Tm: '', source: 'Ghazwani et al., Molecules 2021, 26, 3091 (CC BY)', url: 'https://doi.org/10.3390/molecules26113091' },
  { id: 'salicylic', label: 'Salicylic acid, 2-propanol + ethylene glycol', text: salicylic, mode: 'mixture', Tm: '', source: 'Dabagh et al., BMC Chemistry 2024, 18 (CC BY)', url: 'https://doi.org/10.1186/s13065-024-01188-1' },
];
