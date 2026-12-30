// Iconsax icons, imported one by one (only these end up in the bundle).
import {
	Add, AddSquare, Copy, Edit2, Airplane, ArrowDown2, ArrowLeft, ArrowUp2, ArrowLeft2, ArrowRight, ArrowRight2, ArrowSwapHorizontal, ArrowSwapVertical, Bag2, Briefcase, Building, Building4,
	Apple, Calendar, Car, Card, Clock, CloseCircle, Danger, Flag, Global, Gps, Happyemoji, House2, InfoCircle, Location, Lock1, Map1, Minus, PauseCircle, Profile2User, Refresh2, Timer1, Unlock,
	Routing2, SearchNormal1, Send2, ShieldTick, Star1, TagRight, TicketDiscount, TickCircle, Tree, Wallet2, Whatsapp, Wifi, Wind,
} from 'iconsax-react';
import type { ComponentType, CSSProperties } from 'react';

type IconProps = { variant?: string; size?: number | string; color?: string; className?: string; style?: CSSProperties; 'aria-hidden'?: boolean };
const ICONS = {
	Add, AddSquare, Copy, Edit2, Airplane, ArrowDown2, ArrowLeft, ArrowUp2, ArrowLeft2, ArrowRight, ArrowRight2, ArrowSwapHorizontal, ArrowSwapVertical, Bag2, Briefcase, Building, Building4,
	Apple, Calendar, Car, Card, Clock, CloseCircle, Danger, Flag, Global, Gps, Happyemoji, House2, InfoCircle, Location, Lock1, Map1, Minus, PauseCircle, Profile2User, Refresh2, Timer1, Unlock,
	Routing2, SearchNormal1, Send2, ShieldTick, Star1, TagRight, TicketDiscount, TickCircle, Tree, Wallet2, Whatsapp, Wifi, Wind,
} as unknown as Record<string, ComponentType<IconProps>>;
export type IconName = keyof typeof ICONS;

/** `size` in real px (owner: the form at 90%, done in the code: the call sites give the 90% sizes). */
const DIR = new Set<string>(['ArrowLeft', 'ArrowRight', 'ArrowLeft2', 'ArrowRight2', 'Send2']);

export function Ic({ n, size = 14.5, v = 'Bulk', className }: { n: IconName; size?: number; v?: 'Bulk' | 'Bold' | 'Linear'; className?: string }) {
	const C = ICONS[n];
	// Owner, 26 Dec: icons that point a direction are mirrored in right-to-left (Arabic): CSS flips .ic-dir there.
	const cls = ['ic', DIR.has(n) ? 'ic-dir' : '', className ?? ''].filter(Boolean).join(' ');
	return <C variant={v} size={size} color="currentColor" className={cls} style={{ '--ic': size } as CSSProperties} aria-hidden />;
}
