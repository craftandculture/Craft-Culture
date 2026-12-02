import statusLabel from '../utils/statusLabel';
import statusTone from '../utils/statusTone';

export interface StatusPillProps {
  status: string;
  label?: string;
}

/** A payment status as a ring pill, coloured by what it means */
const StatusPill = ({ status, label }: StatusPillProps) => (
  <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${statusTone(status)}`}>
    {label ?? statusLabel(status)}
  </span>
);

export default StatusPill;
