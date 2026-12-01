import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs';
import ArrowRight from 'lucide/dist/esm/icons/arrow-right.mjs';
import Beef from 'lucide/dist/esm/icons/beef.mjs';
import Bookmark from 'lucide/dist/esm/icons/bookmark.mjs';
import CalendarCheck from 'lucide/dist/esm/icons/calendar-check.mjs';
import CalendarDays from 'lucide/dist/esm/icons/calendar-days.mjs';
import CakeSlice from 'lucide/dist/esm/icons/cake-slice.mjs';
import Check from 'lucide/dist/esm/icons/check.mjs';
import ChevronLeft from 'lucide/dist/esm/icons/chevron-left.mjs';
import ChevronRight from 'lucide/dist/esm/icons/chevron-right.mjs';
import CircleHelp from 'lucide/dist/esm/icons/circle-question-mark.mjs';
import Clock3 from 'lucide/dist/esm/icons/clock-3.mjs';
import CookingPot from 'lucide/dist/esm/icons/cooking-pot.mjs';
import Copy from 'lucide/dist/esm/icons/copy.mjs';
import Download from 'lucide/dist/esm/icons/download.mjs';
import Fish from 'lucide/dist/esm/icons/fish.mjs';
import Heart from 'lucide/dist/esm/icons/heart.mjs';
import Languages from 'lucide/dist/esm/icons/languages.mjs';
import Leaf from 'lucide/dist/esm/icons/leaf.mjs';
import LockKeyhole from 'lucide/dist/esm/icons/lock-keyhole.mjs';
import Moon from 'lucide/dist/esm/icons/moon.mjs';
import MoveRight from 'lucide/dist/esm/icons/move-right.mjs';
import Pencil from 'lucide/dist/esm/icons/pencil.mjs';
import Plus from 'lucide/dist/esm/icons/plus.mjs';
import RotateCcw from 'lucide/dist/esm/icons/rotate-ccw.mjs';
import Salad from 'lucide/dist/esm/icons/salad.mjs';
import Search from 'lucide/dist/esm/icons/search.mjs';
import Settings2 from 'lucide/dist/esm/icons/settings-2.mjs';
import Shuffle from 'lucide/dist/esm/icons/shuffle.mjs';
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs';
import Sparkles from 'lucide/dist/esm/icons/sparkles.mjs';
import Sun from 'lucide/dist/esm/icons/sun.mjs';
import Trash2 from 'lucide/dist/esm/icons/trash.mjs';
import UtensilsCrossed from 'lucide/dist/esm/icons/utensils-crossed.mjs';
import Upload from 'lucide/dist/esm/icons/upload.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

const icons = {
  ArrowLeft, ArrowRight, Beef, Bookmark, CalendarCheck, CalendarDays, CakeSlice,
  Check, ChevronLeft, ChevronRight, CircleHelp, Clock3, CookingPot, Copy, Download,
  Fish, Heart, Languages, Leaf, LockKeyhole, Moon, MoveRight, Pencil, Plus, RotateCcw,
  Salad, Search, Settings2, Shuffle, SlidersHorizontal, Sparkles, Sun, Trash2,
  UtensilsCrossed, Upload, X
};

const escapeAttribute = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

export const icon = (name, size = 18) => {
  const node = icons[name] || icons.CircleHelp;
  const children = node.map(([tag, attributes]) => {
    const attrs = Object.entries(attributes).map(([key, value]) =>
      `${key}="${escapeAttribute(value)}"`
    ).join(' ');
    return `<${tag} ${attrs}></${tag}>`;
  }).join('');
  return `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${children}</svg>`;
};
