import type { Order, Product, ProfitLossConfig } from '../types';
import { getEffectiveOrderItems, summarizeOrderWeight } from './contact';
import { detectOrderChannel, detectOrderDeliveryMode } from './profitLoss';

export type DivisionId =
  | 'dhaka'
  | 'chattogram'
  | 'rajshahi'
  | 'khulna'
  | 'barishal'
  | 'sylhet'
  | 'rangpur'
  | 'mymensingh';

export interface DivisionMeta {
  id: DivisionId;
  bn: string;
  en: string;
}

export const BD_DIVISIONS: DivisionMeta[] = [
  { id: 'dhaka', bn: 'ঢাকা', en: 'Dhaka' },
  { id: 'chattogram', bn: 'চট্টগ্রাম', en: 'Chattogram' },
  { id: 'rajshahi', bn: 'রাজশাহী', en: 'Rajshahi' },
  { id: 'khulna', bn: 'খুলনা', en: 'Khulna' },
  { id: 'rangpur', bn: 'রংপুর', en: 'Rangpur' },
  { id: 'sylhet', bn: 'সিলেট', en: 'Sylhet' },
  { id: 'mymensingh', bn: 'ময়মনসিংহ', en: 'Mymensingh' },
  { id: 'barishal', bn: 'বরিশাল', en: 'Barishal' },
];

const DIVISION_MAP = new Map<DivisionId, DivisionMeta>(BD_DIVISIONS.map((d) => [d.id, d]));

interface DistrictDef {
  id: string;
  bn: string;
  en: string;
  division: DivisionId;
  aliases: string[];
  thanas: Array<{ bn: string; aliases: string[] }>;
}

/**
 * Comprehensive 64-district Bangladesh gazetteer with major thanas/upazilas/areas.
 * Specific district/thana aliases are matched longest-first with smart boundary handling.
 */
const DISTRICT_DEFS: DistrictDef[] = [
  // ===================== DHAKA DIVISION =====================
  {
    id: 'dhaka',
    bn: 'ঢাকা',
    en: 'Dhaka',
    division: 'dhaka',
    aliases: ['ঢাকা', 'dhaka', 'ঢাকা সিটি', 'dhaka city', 'dhaka metro', 'ঢাকা মেট্রো'],
    thanas: [
      { bn: 'মিরপুর', aliases: ['মিরপুর', 'mirpur', 'শেওড়াপাড়া', 'shewrapara', 'কাজীপাড়া', 'kazipara', 'পাইকপাড়া', 'কল্যাণপুর', 'kallyanpur', 'রুপনগর', 'রূপনগর', 'rupnagar', 'পল্লবী', 'pallabi'] },
      { bn: 'উত্তরা', aliases: ['উত্তরা', 'uttara', 'দিয়াবাড়ি', 'diabari', 'আজমপুর', 'azampur', 'আবদুল্লাহপুর', 'abdullahpur'] },
      { bn: 'ধানমন্ডি', aliases: ['ধানমন্ডি', 'dhanmondi', 'জিগাতলা', 'jigatala', 'শংকর', 'সাতমসজিদ'] },
      { bn: 'মোহাম্মদপুর', aliases: ['মোহাম্মদপুর', 'mohammadpur', 'বসিলা', 'bosila', 'আদাবর', 'adabor', 'শেখেরটেক', 'লালমাটিয়া', 'lalmatia', 'শ্যামলী', 'shyamoli', 'আসাদগেট'] },
      { bn: 'গুলশান', aliases: ['গুলশান', 'gulshan', 'নিকেতন', 'niketan', 'বারিধারা', 'baridhara', 'মহাখালী', 'mohakhali'] },
      { bn: 'বনানী', aliases: ['বনানী', 'banani'] },
      { bn: 'বসুন্ধরা', aliases: ['বসুন্ধরা', 'bashundhara', 'বারিধারা ডিওএইচএস', 'কুড়িল', 'kuril', 'যমুনা ফিউচার'] },
      { bn: 'বাড্ডা', aliases: ['বাড্ডা', 'badda', 'নতুন বাজার', 'natun bazar', 'ভাটারা', 'vatara', 'সাতাঁরকুল'] },
      { bn: 'রামপুরা', aliases: ['রামপুরা', 'rampura', 'বনশ্রী', 'banasree', 'হাতিরঝিল', 'hatirjheel', 'আফতাবনগর', 'aftabnagar'] },
      { bn: 'খিলগাঁও', aliases: ['খিলগাঁও', 'khilgaon', 'তালতলা', 'গোড়ান', 'মেরাদিয়া', 'নন্দীপাড়া'] },
      { bn: 'মতিঝিল', aliases: ['মতিঝিল', 'motijheel', 'দিলকুশা', 'আরামবাগ', 'ফকিরাপুল', 'কমলাপুর', 'kamalapur'] },
      { bn: 'পল্টন', aliases: ['পল্টন', 'paltan', 'নয়াপল্টন', 'কাকরাইল', 'kakrail', 'বিজয়নগর', 'শান্তিনগর', 'shantinagar', 'মালিবাগ', 'malibagh', 'মৌচাক', 'mouchak', 'সিদ্ধেশ্বরী'] },
      { bn: 'রমনা', aliases: ['রমনা', 'ramna', 'মগবাজার', 'moghbazar', 'ইস্কাটন', 'eskaton', 'বেইলি রোড', 'bailey road'] },
      { bn: 'শাহবাগ', aliases: ['শাহবাগ', 'shahbag', 'টিএসসি', 'এলিফ্যান্ট রোড', 'elephant road', 'পান্থপথ', 'panthapath'] },
      { bn: 'নিউমার্কেট', aliases: ['নিউমার্কেট', 'নিউ মার্কেট', 'new market', 'আজিমপুর', 'azimpur', 'নীলক্ষেত', 'nilkhet', 'কলাবাগান', 'kalabagan', 'কাঁঠালবাগান', 'গ্রীন রোড', 'green road'] },
      { bn: 'তেজগাঁও', aliases: ['তেজগাঁও', 'tejgaon', 'ফার্মগেট', 'farmgate', 'কারওয়ান বাজার', 'kawran bazar', 'ইন্দিরা রোড', 'নাখালপাড়া', 'কুনিপাড়া', 'শেরেবাংলা নগর', 'আগারগাঁও', 'agargaon'] },
      { bn: 'কাফরুল', aliases: ['কাফরুল', 'kafrul', 'ইব্রাহিমপুর', 'কচুক্ষেত', 'সেনানিবাস', 'ক্যান্টনমেন্ট', 'cantonment', 'ভাষানটেক', 'bhashantek'] },
      { bn: 'খিলক্ষেত', aliases: ['খিলক্ষেত', 'khilkhet', 'নিকুঞ্জ', 'nikunja', 'বিমানবন্দর', 'airport'] },
      { bn: 'উত্তরখান', aliases: ['উত্তরখান', 'uttarkhan', 'উত্তর খান'] },
      { bn: 'দক্ষিণখান', aliases: ['দক্ষিণখান', 'dakshinkhan', 'দক্ষিণ খান'] },
      { bn: 'তুরাগ', aliases: ['তুরাগ', 'turag', 'কামারপাড়া', 'আশকোনা'] },
      { bn: 'যাত্রাবাড়ী', aliases: ['যাত্রাবাড়ী', 'jatrabari', 'শনির আখড়া', 'shanir akhra', 'সায়দাবাদ', 'sayedabad', 'কাজলা', 'মাতুয়াইল', 'রায়েরবাগ'] },
      { bn: 'ডেমরা', aliases: ['ডেমরা', 'demra', 'স্টাফ কোয়ার্টার', 'সারুলিয়া', 'কোনাবাড়ী ডেমরা'] },
      { bn: 'কদমতলী', aliases: ['কদমতলী', 'kadamtali', 'শ্যামপুর', 'shampur', 'জুরাইন', 'jurain', 'পোস্তগোলা', 'postogola'] },
      { bn: 'সবুজবাগ', aliases: ['সবুজবাগ', 'sabujbagh', 'বাসাবো', 'basabo', 'মুগদা', 'mugda', 'মান্ডা', 'মানিকনগর'] },
      { bn: 'লালবাগ', aliases: ['লালবাগ', 'lalbagh', 'হাজারীবাগ', 'hazaribagh', 'চকবাজার', 'chawkbazar', 'মৌলভীবাজার', 'বংশাল', 'bangshal', 'কামরাঙ্গীরচর', 'kamrangirchar'] },
      { bn: 'সূত্রাপুর', aliases: ['সূত্রাপুর', 'sutrapur', 'গেন্ডারিয়া', 'gendaria', 'ওয়ারী', 'wari', 'টিকাটুলী', 'কোতোয়ালি', 'সদরঘাট', 'sadarghat', 'নারিন্দা'] },
      { bn: 'সাভার', aliases: ['সাভার', 'savar', 'হেমায়েতপুর', 'hemayetpur', 'আমিনবাজার', 'aminbazar', 'জাহাঙ্গীরনগর', 'এনাম মেডিকেল'] },
      { bn: 'আশুলিয়া', aliases: ['আশুলিয়া', 'ashulia', 'বাইপাইল', 'baipail', 'জিরাবো', 'jirabo', 'নবীনগর সাভার', 'ইপিজেড সাভার', 'depz'] },
      { bn: 'ধামরাই', aliases: ['ধামরাই', 'dhamrai'] },
      { bn: 'কেরানীগঞ্জ', aliases: ['কেরানীগঞ্জ', 'কেরানিগঞ্জ', 'keraniganj', 'জিনজিরা', 'কদমতলী কেরানীগঞ্জ', 'আটিবাজার', 'হাসানাবাদ'] },
      { bn: 'নবাবগঞ্জ', aliases: ['নবাবগঞ্জ', 'nawabganj'] },
      { bn: 'দোহার', aliases: ['দোহার', 'dohar', 'জয়পাড়া'] },
    ],
  },
  {
    id: 'gazipur',
    bn: 'গাজীপুর',
    en: 'Gazipur',
    division: 'dhaka',
    aliases: ['গাজীপুর', 'গাজিপুর', 'gazipur'],
    thanas: [
      { bn: 'টঙ্গী', aliases: ['টঙ্গী', 'টংগী', 'tongi', 'চেরাগআলী', 'বোর্ডবাজার', 'board bazar', 'কলেজগেট'] },
      { bn: 'গাজীপুর সদর', aliases: ['গাজীপুর সদর', 'জয়দেবপুর', 'joydebpur', 'চৌরাস্তা', 'কোনাবাড়ী', 'konabari', 'কাশিমপুর', 'kashimpur', 'পূবাইল', 'pubail', 'সালনা'] },
      { bn: 'শ্রীপুর', aliases: ['শ্রীপুর', 'sreepur', 'মাওনা', 'mawna', 'জৈনাবাজার'] },
      { bn: 'কালিয়াকৈর', aliases: ['কালিয়াকৈর', 'কালিয়াকৈর', 'kaliakair', 'সফিপুর', 'মৌচাক গাজীপুর', 'চন্দ্রা'] },
      { bn: 'কালীগঞ্জ', aliases: ['কালীগঞ্জ', 'kaliganj'] },
      { bn: 'কাপাসিয়া', aliases: ['কাপাসিয়া', 'kapasia'] },
    ],
  },
  {
    id: 'narayanganj',
    bn: 'নারায়ণগঞ্জ',
    en: 'Narayanganj',
    division: 'dhaka',
    aliases: ['নারায়ণগঞ্জ', 'নারায়নগঞ্জ', 'নারায়ণগঞ্জ', 'narayanganj'],
    thanas: [
      { bn: 'ফতুল্লা', aliases: ['ফতুল্লা', 'fatullah', 'চাষাড়া', 'chashara', 'পাগলা', 'পঞ্চবটি', 'সাইনবোর্ড'] },
      { bn: 'সিদ্ধিরগঞ্জ', aliases: ['সিদ্ধিরগঞ্জ', 'siddhirganj', 'চিটাগাং রোড', 'চট্টগ্রাম রোড', 'শিমরাইল', 'আদমজী', 'সাইনবোর্ড'] },
      { bn: 'নারায়ণগঞ্জ সদর', aliases: ['নারায়ণগঞ্জ সদর', 'কালীরবাজার'] },
      { bn: 'রূপগঞ্জ', aliases: ['রূপগঞ্জ', 'রুপগঞ্জ', 'rupganj', 'ভুলতা', 'গাউছিয়া', 'তারাবো', 'কাঞ্চন'] },
      { bn: 'সোনারগাঁও', aliases: ['সোনারগাঁও', 'সোনারগাঁ', 'sonargaon', 'মোগরাপাড়া', 'কাঁচপুর', 'মেঘনাঘাট'] },
      { bn: 'আড়াইহাজার', aliases: ['আড়াইহাজার', 'araihazar'] },
      { bn: 'বন্দর', aliases: ['বন্দর', 'bandar', 'মদনপুর'] },
    ],
  },
  {
    id: 'narsingdi',
    bn: 'নরসিংদী',
    en: 'Narsingdi',
    division: 'dhaka',
    aliases: ['নরসিংদী', 'narsingdi'],
    thanas: [
      { bn: 'নরসিংদী সদর', aliases: ['নরসিংদী সদর', 'মাধবদী', 'madhabdi', 'পাঁচদোনা', 'ভেলানগর', 'চিনিশপুর'] },
      { bn: 'শিবপুর', aliases: ['শিবপুর', 'shibpur', 'ইটাখোলা'] },
      { bn: 'পলাশ', aliases: ['পলাশ', 'palash', 'ঘোড়াশাল', 'ghorashal'] },
      { bn: 'রায়পুরা', aliases: ['রায়পুরা', 'raipura'] },
      { bn: 'বেলাবো', aliases: ['বেলাবো', 'belabo'] },
      { bn: 'মনোহরদী', aliases: ['মনোহরদী', 'monohardi'] },
    ],
  },
  {
    id: 'tangail',
    bn: 'টাঙ্গাইল',
    en: 'Tangail',
    division: 'dhaka',
    aliases: ['টাঙ্গাইল', 'টাংগাইল', 'tangail'],
    thanas: [
      { bn: 'টাঙ্গাইল সদর', aliases: ['টাঙ্গাইল সদর', 'করটিয়া', 'সন্তোষ'] },
      { bn: 'মির্জাপুর', aliases: ['মির্জাপুর', 'mirzapur'] },
      { bn: 'মধুপুর', aliases: ['মধুপুর', 'madhupur'] },
      { bn: 'ঘাটাইল', aliases: ['ঘাটাইল', 'ghatail'] },
      { bn: 'সখীপুর', aliases: ['সখীপুর', 'সখিপুর', 'sakhipur'] },
      { bn: 'কালিহাতী', aliases: ['কালিহাতী', 'kalihati', 'এলেঙ্গা', 'elenga'] },
      { bn: 'ভূঞাপুর', aliases: ['ভূঞাপুর', 'ভুঞাপুর', 'bhuapur'] },
      { bn: 'গোপালপুর', aliases: ['গোপালপুর', 'gopalpur'] },
      { bn: 'বাসাইল', aliases: ['বাসাইল', 'basail'] },
      { bn: 'দেলদুয়ার', aliases: ['দেলদুয়ার', 'delduar'] },
      { bn: 'নাগরপুর', aliases: ['নাগরপুর', 'nagarpur'] },
      { bn: 'ধনবাড়ী', aliases: ['ধনবাড়ী', 'dhanbari'] },
    ],
  },
  {
    id: 'kishoreganj',
    bn: 'কিশোরগঞ্জ',
    en: 'Kishoreganj',
    division: 'dhaka',
    aliases: ['কিশোরগঞ্জ', 'kishoreganj'],
    thanas: [
      { bn: 'ভৈরব', aliases: ['ভৈরব', 'bhairab'] },
      { bn: 'বাজিতপুর', aliases: ['বাজিতপুর', 'bajitpur'] },
      { bn: 'কুলিয়ারচর', aliases: ['কুলিয়ারচর', 'kuliarchar'] },
      { bn: 'কিশোরগঞ্জ সদর', aliases: ['কিশোরগঞ্জ সদর'] },
      { bn: 'করিমগঞ্জ', aliases: ['করিমগঞ্জ', 'karimganj'] },
      { bn: 'হোসেনপুর', aliases: ['হোসেনপুর', 'hossainpur'] },
      { bn: 'পাকুন্দিয়া', aliases: ['পাকুন্দিয়া', 'pakundia'] },
      { bn: 'কটিয়াদী', aliases: ['কটিয়াদী', 'katiadi'] },
      { bn: 'তাড়াইল', aliases: ['তাড়াইল', 'tarail'] },
      { bn: 'ইটনা', aliases: ['ইটনা', 'itna'] },
      { bn: 'অষ্টগ্রাম', aliases: ['অষ্টগ্রাম', 'austagram'] },
      { bn: 'নিকলী', aliases: ['নিকলী', 'nikli'] },
    ],
  },
  {
    id: 'manikganj',
    bn: 'মানিকগঞ্জ',
    en: 'Manikganj',
    division: 'dhaka',
    aliases: ['মানিকগঞ্জ', 'manikganj'],
    thanas: [
      { bn: 'মানিকগঞ্জ সদর', aliases: ['মানিকগঞ্জ সদর'] },
      { bn: 'সিংগাইর', aliases: ['সিংগাইর', 'singair'] },
      { bn: 'সাটুরিয়া', aliases: ['সাটুরিয়া', 'saturia'] },
      { bn: 'ঘিওর', aliases: ['ঘিওর', 'ghior'] },
      { bn: 'শিবালয়', aliases: ['শিবালয়', 'shibaloy', 'পাটুরিয়া', 'আরিচা'] },
      { bn: 'হরিরামপুর', aliases: ['হরিরামপুর', 'harirampur'] },
      { bn: 'দৌলতপুর', aliases: ['দৌলতপুর', 'daulatpur', 'দৌলতপুর মানিকগঞ্জ'] },
    ],
  },
  {
    id: 'munshiganj',
    bn: 'মুন্সিগঞ্জ',
    en: 'Munshiganj',
    division: 'dhaka',
    aliases: ['মুন্সিগঞ্জ', 'মুন্সীগঞ্জ', 'munshiganj'],
    thanas: [
      { bn: 'মুন্সিগঞ্জ সদর', aliases: ['মুন্সিগঞ্জ সদর', 'মিরকাদিম'] },
      { bn: 'শ্রীনগর', aliases: ['শ্রীনগর', 'sreenagar'] },
      { bn: 'সিরাজদিখান', aliases: ['সিরাজদিখান', 'sirajdikhan'] },
      { bn: 'লৌহজং', aliases: ['লৌহজং', 'louhajang', 'মাওয়া', 'mawa'] },
      { bn: 'টঙ্গীবাড়ি', aliases: ['টঙ্গীবাড়ি', 'tongibari'] },
      { bn: 'গজারিয়া', aliases: ['গজারিয়া', 'gazaria'] },
    ],
  },
  {
    id: 'faridpur',
    bn: 'ফরিদপুর',
    en: 'Faridpur',
    division: 'dhaka',
    aliases: ['ফরিদপুর', 'faridpur'],
    thanas: [
      { bn: 'ফরিদপুর সদর', aliases: ['ফরিদপুর সদর'] },
      { bn: 'ভাঙ্গা', aliases: ['ভাঙ্গা', 'ভাংগা', 'bhanga'] },
      { bn: 'বোয়ালমারী', aliases: ['বোয়ালমারী', 'boalmari'] },
      { bn: 'মধুখালী', aliases: ['মধুখালী', 'madhukhali'] },
      { bn: 'নগরকান্দা', aliases: ['নগরকান্দা', 'nagarkanda'] },
      { bn: 'আলফাডাঙ্গা', aliases: ['আলফাডাঙ্গা', 'alfadanga'] },
      { bn: 'সদরপুর', aliases: ['সদরপুর', 'sadarpur'] },
      { bn: 'সালথা', aliases: ['সালথা', 'saltha'] },
      { bn: 'চরভদ্রাসন', aliases: ['চরভদ্রাসন', 'charbhadrasan'] },
    ],
  },
  {
    id: 'gopalganj',
    bn: 'গোপালগঞ্জ',
    en: 'Gopalganj',
    division: 'dhaka',
    aliases: ['গোপালগঞ্জ', 'gopalganj'],
    thanas: [
      { bn: 'গোপালগঞ্জ সদর', aliases: ['গোপালগঞ্জ সদর'] },
      { bn: 'টুঙ্গিপাড়া', aliases: ['টুঙ্গিপাড়া', 'tungipara'] },
      { bn: 'কোটালীপাড়া', aliases: ['কোটালীপাড়া', 'kotalipara'] },
      { bn: 'কাশিয়ানী', aliases: ['কাশিয়ানী', 'kashiani'] },
      { bn: 'মুকসুদপুর', aliases: ['মুকসুদপুর', 'muksudpur'] },
    ],
  },
  {
    id: 'madaripur',
    bn: 'মাদারীপুর',
    en: 'Madaripur',
    division: 'dhaka',
    aliases: ['মাদারীপুর', 'মাদারিপুর', 'madaripur'],
    thanas: [
      { bn: 'মাদারীপুর সদর', aliases: ['মাদারীপুর সদর'] },
      { bn: 'শিবচর', aliases: ['শিবচর', 'shibchar'] },
      { bn: 'কালকিনি', aliases: ['কালকিনি', 'kalkini'] },
      { bn: 'রাজৈর', aliases: ['রাজৈর', 'rajoir', 'টেকেরহাট'] },
    ],
  },
  {
    id: 'rajbari',
    bn: 'রাজবাড়ী',
    en: 'Rajbari',
    division: 'dhaka',
    aliases: ['রাজবাড়ী', 'রাজবাড়ি', 'rajbari'],
    thanas: [
      { bn: 'রাজবাড়ী সদর', aliases: ['রাজবাড়ী সদর'] },
      { bn: 'গোয়ালন্দ', aliases: ['গোয়ালন্দ', 'goalanda', 'দৌলতদিয়া'] },
      { bn: 'পাংশা', aliases: ['পাংশা', 'pangsha'] },
      { bn: 'বালিয়াকান্দি', aliases: ['বালিয়াকান্দি', 'baliakandi'] },
      { bn: 'কালুখালী', aliases: ['কালুখালী', 'kalukhali'] },
    ],
  },
  {
    id: 'shariatpur',
    bn: 'শরীয়তপুর',
    en: 'Shariatpur',
    division: 'dhaka',
    aliases: ['শরীয়তপুর', 'শরিয়তপুর', 'shariatpur'],
    thanas: [
      { bn: 'শরীয়তপুর সদর', aliases: ['শরীয়তপুর সদর', 'পালং'] },
      { bn: 'জাজিরা', aliases: ['জাজিরা', 'zajira'] },
      { bn: 'নড়িয়া', aliases: ['নড়িয়া', 'naria'] },
      { bn: 'ভেদরগঞ্জ', aliases: ['ভেদরগঞ্জ', 'bhedarganj'] },
      { bn: 'ডামুড্যা', aliases: ['ডামুড্যা', 'damudya'] },
      { bn: 'গোসাইরহাট', aliases: ['গোসাইরহাট', 'gosairhat'] },
    ],
  },

  // ===================== CHATTOGRAM DIVISION =====================
  {
    id: 'chattogram',
    bn: 'চট্টগ্রাম',
    en: 'Chattogram',
    division: 'chattogram',
    aliases: ['চট্টগ্রাম', 'চট্রগ্রাম', 'chattogram', 'chittagong', 'ctg'],
    thanas: [
      { bn: 'আগ্রাবাদ', aliases: ['আগ্রাবাদ', 'agrabad', 'ডবলমুরিং', 'double mooring'] },
      { bn: 'পাঁচলাইশ', aliases: ['পাঁচলাইশ', 'panchlaish', 'নাসিরাবাদ', 'nasirabad', 'জিইসি', 'gec', 'ষোলশহর', 'মুরাদপুর'] },
      { bn: 'খুলশী', aliases: ['খুলশী', 'khulshi', 'জাকির হোসেন রোড'] },
      { bn: 'চান্দগাঁও', aliases: ['চান্দগাঁও', 'chandgaon', 'বহদ্দারহাট', 'bahaddarhat'] },
      { bn: 'কোতোয়ালী', aliases: ['কোতোয়ালী', 'কোতোয়ালি', 'kotwali', 'কোতোয়ালী চট্টগ্রাম', 'আন্দরকিল্লা', 'নিউমার্কেট চট্টগ্রাম', 'রিয়াজউদ্দিন বাজার', 'লালদিঘী'] },
      { bn: 'হালিশহর', aliases: ['হালিশহর', 'halishahar'] },
      { bn: 'পাহাড়তলী', aliases: ['পাহাড়তলী', 'pahartali', 'একে খান', 'ak khan', 'অলংকার'] },
      { bn: 'পতেঙ্গা', aliases: ['পতেঙ্গা', 'patenga', 'সিইপিজেড', 'cepz', 'ইপিজেড চট্টগ্রাম'] },
      { bn: 'বায়েজিদ', aliases: ['বায়েজিদ', 'bayezid', 'অক্সিজেন'] },
      { bn: 'বাকলিয়া', aliases: ['বাকলিয়া', 'bakalia', 'চকবাজার চট্টগ্রাম'] },
      { bn: 'সীতাকুণ্ড', aliases: ['সীতাকুণ্ড', 'সীতাকুন্ড', 'sitakunda', 'কুমিরা', 'ভাটিয়ারী'] },
      { bn: 'মিরসরাই', aliases: ['মিরসরাই', 'mirsarai', 'বারইয়ারহাট'] },
      { bn: 'হাটহাজারী', aliases: ['হাটহাজারী', 'hathazari'] },
      { bn: 'পটিয়া', aliases: ['পটিয়া', 'patiya'] },
      { bn: 'রাউজান', aliases: ['রাউজান', 'raozan'] },
      { bn: 'রাঙ্গুনিয়া', aliases: ['রাঙ্গুনিয়া', 'rangunia'] },
      { bn: 'বোয়ালখালী', aliases: ['বোয়ালখালী', 'boalkhali'] },
      { bn: 'লোহাগাড়া', aliases: ['লোহাগাড়া', 'lohagara'] },
      { bn: 'সাতকানিয়া', aliases: ['সাতকানিয়া', 'satkania', 'কেরানীহাট'] },
      { bn: 'ফটিকছড়ি', aliases: ['ফটিকছড়ি', 'fatikchhari'] },
      { bn: 'আনোয়ারা', aliases: ['আনোয়ারা', 'anwara'] },
      { bn: 'বাঁশখালী', aliases: ['বাঁশখালী', 'banskhali'] },
      { bn: 'চন্দনাইশ', aliases: ['চন্দনাইশ', 'chandanaish'] },
      { bn: 'সন্দ্বীপ', aliases: ['সন্দ্বীপ', 'sandwip'] },
      { bn: 'কর্ণফুলী', aliases: ['কর্ণফুলী', 'karnaphuli'] },
    ],
  },
  {
    id: 'coxsbazar',
    bn: 'কক্সবাজার',
    en: "Cox's Bazar",
    division: 'chattogram',
    aliases: ['কক্সবাজার', 'cox bazar', "cox's bazar", 'coxsbazar'],
    thanas: [
      { bn: 'কক্সবাজার সদর', aliases: ['কক্সবাজার সদর', 'কলাতলী'] },
      { bn: 'চকরিয়া', aliases: ['চকরিয়া', 'chakaria'] },
      { bn: 'টেকনাফ', aliases: ['টেকনাফ', 'teknaf'] },
      { bn: 'উখিয়া', aliases: ['উখিয়া', 'ukhia'] },
      { bn: 'রামু', aliases: ['রামু', 'ramu'] },
      { bn: 'পেকুয়া', aliases: ['পেকুয়া', 'pekua'] },
      { bn: 'মহেশখালী', aliases: ['মহেশখালী', 'maheshkhali'] },
      { bn: 'কুতুবদিয়া', aliases: ['কুতুবদিয়া', 'kutubdia'] },
    ],
  },
  {
    id: 'cumilla',
    bn: 'কুমিল্লা',
    en: 'Cumilla',
    division: 'chattogram',
    aliases: ['কুমিল্লা', 'cumilla', 'comilla'],
    thanas: [
      { bn: 'কুমিল্লা সদর', aliases: ['কুমিল্লা সদর', 'কান্দিরপাড়', 'আদর্শ সদর', 'টমসম ব্রিজ', 'কোটবাড়ি'] },
      { bn: 'লাকসাম', aliases: ['লাকসাম', 'laksam'] },
      { bn: 'চৌদ্দগ্রাম', aliases: ['চৌদ্দগ্রাম', 'chauddagram'] },
      { bn: 'দাউদকান্দি', aliases: ['দাউদকান্দি', 'daudkandi', 'গৌরীপুর কুমিল্লা'] },
      { bn: 'বুড়িচং', aliases: ['বুড়িচং', 'burichang', 'ময়নামতি', 'ক্যান্টনমেন্ট কুমিল্লা'] },
      { bn: 'দেবিদ্বার', aliases: ['দেবিদ্বার', 'debidwar'] },
      { bn: 'চান্দিনা', aliases: ['চান্দিনা', 'chandina'] },
      { bn: 'হোমনা', aliases: ['হোমনা', 'homna'] },
      { bn: 'মুরাদনগর', aliases: ['মুরাদনগর', 'muradnagar', 'কোম্পানীগঞ্জ কুমিল্লা'] },
      { bn: 'বরুড়া', aliases: ['বরুড়া', 'barura'] },
      { bn: 'ব্রাহ্মণপাড়া', aliases: ['ব্রাহ্মণপাড়া', 'brahmanpara'] },
      { bn: 'নাঙ্গলকোট', aliases: ['নাঙ্গলকোট', 'nangalkot'] },
      { bn: 'মনোহরগঞ্জ', aliases: ['মনোহরগঞ্জ', 'monoharganj'] },
      { bn: 'তিতাস', aliases: ['তিতাস', 'titas'] },
      { bn: 'মেঘনা', aliases: ['মেঘনা', 'মেঘনা কুমিল্লা', 'meghna'] },
      { bn: 'লালমাই', aliases: ['লালমাই', 'lalmai'] },
    ],
  },
  {
    id: 'chandpur',
    bn: 'চাঁদপুর',
    en: 'Chandpur',
    division: 'chattogram',
    aliases: ['চাঁদপুর', 'চাদপুর', 'chandpur'],
    thanas: [
      { bn: 'চাঁদপুর সদর', aliases: ['চাঁদপুর সদর'] },
      { bn: 'হাজীগঞ্জ', aliases: ['হাজীগঞ্জ', 'hajiganj'] },
      { bn: 'ফরিদগঞ্জ', aliases: ['ফরিদগঞ্জ', 'faridganj'] },
      { bn: 'মতলব উত্তর', aliases: ['মতলব উত্তর', 'matlab north'] },
      { bn: 'মতলব দক্ষিণ', aliases: ['মতলব দক্ষিণ', 'matlab south', 'মতলব'] },
      { bn: 'শাহরাস্তি', aliases: ['শাহরাস্তি', 'shahrasti'] },
      { bn: 'কচুয়া', aliases: ['কচুয়া', 'কচুয়া চাঁদপুর', 'kachua'] },
      { bn: 'হাইমচর', aliases: ['হাইমচর', 'haimchar'] },
    ],
  },
  {
    id: 'feni',
    bn: 'ফেনী',
    en: 'Feni',
    division: 'chattogram',
    aliases: ['ফেনী', 'ফেনি', 'feni'],
    thanas: [
      { bn: 'ফেনী সদর', aliases: ['ফেনী সদর', 'মহিপাল'] },
      { bn: 'দাগনভূঞা', aliases: ['দাগনভূঞা', 'daganbhuiyan'] },
      { bn: 'ছাগলনাইয়া', aliases: ['ছাগলনাইয়া', 'chhagalnaiya'] },
      { bn: 'সোনাগাজী', aliases: ['সোনাগাজী', 'sonagazi'] },
      { bn: 'পরশুরাম', aliases: ['পরশুরাম', 'parshuram'] },
      { bn: 'ফুলগাজী', aliases: ['ফুলগাজী', 'fulgazi'] },
    ],
  },
  {
    id: 'noakhali',
    bn: 'নোয়াখালী',
    en: 'Noakhali',
    division: 'chattogram',
    aliases: ['নোয়াখালী', 'নোয়াখালী', 'noakhali'],
    thanas: [
      { bn: 'নোয়াখালী সদর', aliases: ['নোয়াখালী সদর', 'মাইজদী', 'maijdee', 'সুধারাম'] },
      { bn: 'বেগমগঞ্জ', aliases: ['বেগমগঞ্জ', 'begumganj', 'চৌমুহনী', 'chowmuhani'] },
      { bn: 'সেনবাগ', aliases: ['সেনবাগ', 'senbag'] },
      { bn: 'চাটখিল', aliases: ['চাটখিল', 'chatkhil'] },
      { bn: 'কোম্পানীগঞ্জ', aliases: ['কোম্পানীগঞ্জ', 'companiganj', 'বসুরহাট'] },
      { bn: 'হাতিয়া', aliases: ['হাতিয়া', 'hatiya'] },
      { bn: 'সোনাইমুড়ী', aliases: ['সোনাইমুড়ী', 'sonaimuri'] },
      { bn: 'কবিরহাট', aliases: ['কবিরহাট', 'kabirhat'] },
      { bn: 'সুবর্ণচর', aliases: ['সুবর্ণচর', 'subarnachar'] },
    ],
  },
  {
    id: 'lakshmipur',
    bn: 'লক্ষ্মীপুর',
    en: 'Lakshmipur',
    division: 'chattogram',
    aliases: ['লক্ষ্মীপুর', 'লক্ষীপুর', 'লক্ষিপুর', 'lakshmipur', 'laxmipur'],
    thanas: [
      { bn: 'লক্ষ্মীপুর সদর', aliases: ['লক্ষ্মীপুর সদর'] },
      { bn: 'রামগঞ্জ', aliases: ['রামগঞ্জ', 'ramganj'] },
      { bn: 'রায়পুর', aliases: ['রায়পুর', 'raipur'] },
      { bn: 'রামগতি', aliases: ['রামগতি', 'ramgati'] },
      { bn: 'কমলনগর', aliases: ['কমলনগর', 'kamalnagar'] },
    ],
  },
  {
    id: 'brahmanbaria',
    bn: 'ব্রাহ্মণবাড়িয়া',
    en: 'Brahmanbaria',
    division: 'chattogram',
    aliases: ['ব্রাহ্মণবাড়িয়া', 'ব্রাহ্মনবাড়িয়া', 'বি-বাড়িয়া', 'বিবাড়িয়া', 'brahmanbaria', 'b.baria', 'bbaria'],
    thanas: [
      { bn: 'ব্রাহ্মণবাড়িয়া সদর', aliases: ['ব্রাহ্মণবাড়িয়া সদর'] },
      { bn: 'আশুগঞ্জ', aliases: ['আশুগঞ্জ', 'ashuganj'] },
      { bn: 'সরাইল', aliases: ['সরাইল', 'sarail', 'বিশ্বরোড'] },
      { bn: 'কসবা', aliases: ['কসবা', 'kasba'] },
      { bn: 'আখাউড়া', aliases: ['আখাউড়া', 'akhaura'] },
      { bn: 'নবীনগর', aliases: ['নবীনগর', 'nabinagar'] },
      { bn: 'বাঞ্ছারামপুর', aliases: ['বাঞ্ছারামপুর', 'bancharampur'] },
      { bn: 'নাসিরনগর', aliases: ['নাসিরনগর', 'nasirnagar'] },
      { bn: 'বিজয়নগর', aliases: ['বিজয়নগর', 'bijoynagar'] },
    ],
  },
  {
    id: 'rangamati',
    bn: 'রাঙামাটি',
    en: 'Rangamati',
    division: 'chattogram',
    aliases: ['রাঙামাটি', 'রাঙ্গামাটি', 'rangamati'],
    thanas: [
      { bn: 'রাঙামাটি সদর', aliases: ['রাঙামাটি সদর'] },
      { bn: 'কাপ্তাই', aliases: ['কাপ্তাই', 'kaptai'] },
      { bn: 'বাঘাইছড়ি', aliases: ['বাঘাইছড়ি', 'baghaichhari', 'সাজেক'] },
      { bn: 'লংগদু', aliases: ['লংগদু', 'langadu'] },
    ],
  },
  {
    id: 'bandarban',
    bn: 'বান্দরবান',
    en: 'Bandarban',
    division: 'chattogram',
    aliases: ['বান্দরবান', 'bandarban'],
    thanas: [
      { bn: 'বান্দরবান সদর', aliases: ['বান্দরবান সদর'] },
      { bn: 'লামা', aliases: ['লামা', 'lama'] },
      { bn: 'আলীকদম', aliases: ['আলীকদম', 'alikadam'] },
      { bn: 'নাইক্ষ্যংছড়ি', aliases: ['নাইক্ষ্যংছড়ি', 'naikhongchhari'] },
    ],
  },
  {
    id: 'khagrachhari',
    bn: 'খাগড়াছড়ি',
    en: 'Khagrachhari',
    division: 'chattogram',
    aliases: ['খাগড়াছড়ি', 'খাগরাছড়ি', 'khagrachhari', 'khagrachari'],
    thanas: [
      { bn: 'খাগড়াছড়ি সদর', aliases: ['খাগড়াছড়ি সদর'] },
      { bn: 'দীঘিনালা', aliases: ['দীঘিনালা', 'dighinala'] },
      { bn: 'মাটিরাঙ্গা', aliases: ['মাটিরাঙ্গা', 'matiranga'] },
      { bn: 'রামগড়', aliases: ['রামগড়', 'ramgarh'] },
    ],
  },

  // ===================== RAJSHAHI DIVISION =====================
  {
    id: 'rajshahi',
    bn: 'রাজশাহী',
    en: 'Rajshahi',
    division: 'rajshahi',
    aliases: ['রাজশাহী', 'রাজশাহি', 'rajshahi'],
    thanas: [
      { bn: 'বোয়ালিয়া', aliases: ['বোয়ালিয়া', 'boalia', 'সাহেব বাজার', 'তালাইমারী'] },
      { bn: 'রাজপাড়া', aliases: ['রাজপাড়া', 'rajpara', 'লক্ষ্মীপুর রাজশাহী'] },
      { bn: 'মতিহার', aliases: ['মতিহার', 'motihar', 'বিনোদপুর', 'কাজলা রাজশাহী'] },
      { bn: 'শাহমখদুম', aliases: ['শাহমখদুম', 'shah makhdum'] },
      { bn: 'পবা', aliases: ['পবা', 'paba', 'নওহাটা'] },
      { bn: 'গোদাগাড়ী', aliases: ['গোদাগাড়ী', 'godagari'] },
      { bn: 'তানোর', aliases: ['তানোর', 'tanore'] },
      { bn: 'বাঘা', aliases: ['বাঘা', 'bagha'] },
      { bn: 'চারঘাট', aliases: ['চারঘাট', 'charghat'] },
      { bn: 'পুঠিয়া', aliases: ['পুঠিয়া', 'puthia'] },
      { bn: 'বাগমারা', aliases: ['বাগমারা', 'bagmara'] },
      { bn: 'দুর্গাপুর', aliases: ['দুর্গাপুর', 'durgapur', 'দুর্গাপুর রাজশাহী'] },
    ],
  },
  {
    id: 'bogura',
    bn: 'বগুড়া',
    en: 'Bogura',
    division: 'rajshahi',
    aliases: ['বগুড়া', 'বগুরা', 'bogura', 'bogra'],
    thanas: [
      { bn: 'বগুড়া সদর', aliases: ['বগুড়া সদর', 'সাতমাথা', 'satmatha'] },
      { bn: 'শেরপুর', aliases: ['শেরপুর', 'sherpur', 'শেরপুর বগুড়া'] },
      { bn: 'শিবগঞ্জ', aliases: ['শিবগঞ্জ', 'shibganj', 'শিবগঞ্জ বগুড়া', 'মহাস্থানগড়'] },
      { bn: 'সান্তাহার', aliases: ['সান্তাহার', 'santahar', 'আদমদীঘি'] },
      { bn: 'শাজাহানপুর', aliases: ['শাজাহানপুর', 'shajahanpur'] },
      { bn: 'গাবতলী', aliases: ['গাবতলী', 'gabtali', 'গাবতলী বগুড়া'] },
      { bn: 'দুপচাঁচিয়া', aliases: ['দুপচাঁচিয়া', 'dupchanchia'] },
      { bn: 'ধুনট', aliases: ['ধুনট', 'dhunat'] },
      { bn: 'কাহালু', aliases: ['কাহালু', 'kahaloo'] },
    ],
  },
  {
    id: 'pabna',
    bn: 'পাবনা',
    en: 'Pabna',
    division: 'rajshahi',
    aliases: ['পাবনা', 'pabna'],
    thanas: [
      { bn: 'ঈশ্বরদী', aliases: ['ঈশ্বরদী', 'ishwardi', 'রূপপুর'] },
      { bn: 'পাবনা সদর', aliases: ['পাবনা সদর'] },
      { bn: 'সাঁথিয়া', aliases: ['সাঁথিয়া', 'santhia'] },
      { bn: 'চাটমোহর', aliases: ['চাটমোহর', 'chatmohar'] },
      { bn: 'বেড়া', aliases: ['বেড়া', 'bera'] },
      { bn: 'সুজানগর', aliases: ['সুজানগর', 'sujanagar'] },
      { bn: 'ভাঙ্গুড়া', aliases: ['ভাঙ্গুড়া', 'bhangura'] },
    ],
  },
  {
    id: 'sirajganj',
    bn: 'সিরাজগঞ্জ',
    en: 'Sirajganj',
    division: 'rajshahi',
    aliases: ['সিরাজগঞ্জ', 'sirajganj'],
    thanas: [
      { bn: 'সিরাজগঞ্জ সদর', aliases: ['সিরাজগঞ্জ সদর'] },
      { bn: 'শাহজাদপুর', aliases: ['শাহজাদপুর', 'shahjadpur'] },
      { bn: 'উল্লাপাড়া', aliases: ['উল্লাপাড়া', 'ullapara'] },
      { bn: 'রায়গঞ্জ', aliases: ['রায়গঞ্জ', 'raiganj'] },
      { bn: 'বেলকুচি', aliases: ['বেলকুচি', 'belkuchi'] },
      { bn: 'কামারখন্দ', aliases: ['কামারখন্দ', 'kamarkhand'] },
      { bn: 'কাজীপুর', aliases: ['কাজীপুর', 'kazipur'] },
      { bn: 'তাড়াশ', aliases: ['তাড়াশ', 'tarash'] },
      { bn: 'চৌহালী', aliases: ['চৌহালী', 'chauhali'] },
    ],
  },
  {
    id: 'natore',
    bn: 'নাটোর',
    en: 'Natore',
    division: 'rajshahi',
    aliases: ['নাটোর', 'natore'],
    thanas: [
      { bn: 'নাটোর সদর', aliases: ['নাটোর সদর'] },
      { bn: 'সিংড়া', aliases: ['সিংড়া', 'singra'] },
      { bn: 'বড়াইগ্রাম', aliases: ['বড়াইগ্রাম', 'baraigram', 'বনপাড়া'] },
      { bn: 'লালপুর', aliases: ['লালপুর', 'lalpur'] },
      { bn: 'গুরুদাসপুর', aliases: ['গুরুদাসপুর', 'gurudaspur'] },
      { bn: 'বাগাতিপাড়া', aliases: ['বাগাতিপাড়া', 'bagatipara'] },
    ],
  },
  {
    id: 'naogaon',
    bn: 'নওগাঁ',
    en: 'Naogaon',
    division: 'rajshahi',
    aliases: ['নওগাঁ', 'নওগা', 'naogaon'],
    thanas: [
      { bn: 'নওগাঁ সদর', aliases: ['নওগাঁ সদর'] },
      { bn: 'পত্নীতলা', aliases: ['পত্নীতলা', 'patnitala', 'নজিপুর'] },
      { bn: 'মহাদেবপুর', aliases: ['মহাদেবপুর', 'mohadevpur'] },
      { bn: 'মান্দা', aliases: ['মান্দা', 'manda'] },
      { bn: 'সাপাহার', aliases: ['সাপাহার', 'sapahar'] },
      { bn: 'বদলগাছী', aliases: ['বদলগাছী', 'badalgachhi'] },
      { bn: 'আত্রাই', aliases: ['আত্রাই', 'atrai'] },
    ],
  },
  {
    id: 'chapainawabganj',
    bn: 'চাঁপাইনবাবগঞ্জ',
    en: 'Chapainawabganj',
    division: 'rajshahi',
    aliases: ['চাঁপাইনবাবগঞ্জ', 'চাপাইনবাবগঞ্জ', 'chapainawabganj', 'nawabganj rajshahi'],
    thanas: [
      { bn: 'সদর', aliases: ['চাঁপাইনবাবগঞ্জ সদর'] },
      { bn: 'শিবগঞ্জ', aliases: ['শিবগঞ্জ', 'shibganj', 'শিবগঞ্জ চাঁপাই', 'সোনামসজিদ', 'কানসাট'] },
      { bn: 'গোমস্তাপুর', aliases: ['গোমস্তাপুর', 'gomastapur', 'রহনপুর'] },
      { bn: 'নাচোল', aliases: ['নাচোল', 'nachole'] },
      { bn: 'ভোলাহাট', aliases: ['ভোলাহাট', 'bholahat'] },
    ],
  },
  {
    id: 'joypurhat',
    bn: 'জয়পুরহাট',
    en: 'Joypurhat',
    division: 'rajshahi',
    aliases: ['জয়পুরহাট', 'জয়পুরহাট', 'joypurhat'],
    thanas: [
      { bn: 'জয়পুরহাট সদর', aliases: ['জয়পুরহাট সদর'] },
      { bn: 'পাঁচবিবি', aliases: ['পাঁচবিবি', 'panchbibi'] },
      { bn: 'আক্কেলপুর', aliases: ['আক্কেলপুর', 'akkelpur'] },
      { bn: 'কালাই', aliases: ['কালাই', 'kalai'] },
      { bn: 'ক্ষেতলাল', aliases: ['ক্ষেতলাল', 'khetlal'] },
    ],
  },

  // ===================== KHULNA DIVISION =====================
  {
    id: 'khulna',
    bn: 'খুলনা',
    en: 'Khulna',
    division: 'khulna',
    aliases: ['খুলনা', 'khulna'],
    thanas: [
      { bn: 'খুলনা সদর', aliases: ['খুলনা সদর', 'শিববাড়ী', 'ময়লাপোতা'] },
      { bn: 'সোনাডাঙ্গা', aliases: ['সোনাডাঙ্গা', 'sonadanga'] },
      { bn: 'খালিশপুর', aliases: ['খালিশপুর', 'khalishpur'] },
      { bn: 'দৌলতপুর', aliases: ['দৌলতপুর', 'daulatpur', 'দৌলতপুর খুলনা'] },
      { bn: 'ডুমুরিয়া', aliases: ['ডুমুরিয়া', 'dumuria'] },
      { bn: 'রূপসা', aliases: ['রূপসা', 'rupsha'] },
      { bn: 'ফুলতলা', aliases: ['ফুলতলা', 'phultala'] },
      { bn: 'পাইকগাছা', aliases: ['পাইকগাছা', 'paikgachha'] },
      { bn: 'কয়রা', aliases: ['কয়রা', 'koyra'] },
      { bn: 'বটিয়াঘাটা', aliases: ['বটিয়াঘাটা', 'batiaghata'] },
      { bn: 'দিঘলিয়া', aliases: ['দিঘলিয়া', 'dighalia'] },
    ],
  },
  {
    id: 'jashore',
    bn: 'যশোর',
    en: 'Jashore',
    division: 'khulna',
    aliases: ['যশোর', 'যশোহর', 'jashore', 'jessore'],
    thanas: [
      { bn: 'যশোর সদর', aliases: ['যশোর সদর'] },
      { bn: 'বেনাপোল', aliases: ['বেনাপোল', 'benapole', 'শার্শা', 'sharsha'] },
      { bn: 'ঝিকরগাছা', aliases: ['ঝিকরগাছা', 'jhikargachha'] },
      { bn: 'অভয়নগর', aliases: ['অভয়নগর', 'abhaynagar', 'নোয়াপাড়া', 'noapara'] },
      { bn: 'মণিরামপুর', aliases: ['মণিরামপুর', 'মনিরামপুর', 'manirampur'] },
      { bn: 'কেশবপুর', aliases: ['কেশবপুর', 'keshabpur'] },
      { bn: 'চৌগাছা', aliases: ['চৌগাছা', 'chaugachha'] },
      { bn: 'বাঘারপাড়া', aliases: ['বাঘারপাড়া', 'bagharpara'] },
    ],
  },
  {
    id: 'satkhira',
    bn: 'সাতক্ষীরা',
    en: 'Satkhira',
    division: 'khulna',
    aliases: ['সাতক্ষীরা', 'সাতক্ষিরা', 'satkhira'],
    thanas: [
      { bn: 'সাতক্ষীরা সদর', aliases: ['সাতক্ষীরা সদর'] },
      { bn: 'তালা', aliases: ['তালা', 'tala'] },
      { bn: 'শ্যামনগর', aliases: ['শ্যামনগর', 'shyamnagar'] },
      { bn: 'আশাশুনি', aliases: ['আশাশুনি', 'assasuni'] },
      { bn: 'কলারোয়া', aliases: ['কলারোয়া', 'kalaroa'] },
      { bn: 'দেবহাটা', aliases: ['দেবহাটা', 'debhata'] },
    ],
  },
  {
    id: 'bagerhat',
    bn: 'বাগেরহাট',
    en: 'Bagerhat',
    division: 'khulna',
    aliases: ['বাগেরহাট', 'bagerhat'],
    thanas: [
      { bn: 'বাগেরহাট সদর', aliases: ['বাগেরহাট সদর'] },
      { bn: 'মোংলা', aliases: ['মোংলা', 'মংলা', 'mongla'] },
      { bn: 'মোরেলগঞ্জ', aliases: ['মোরেলগঞ্জ', 'morrelganj'] },
      { bn: 'রামপাল', aliases: ['রামপাল', 'rampal'] },
      { bn: 'ফকিরহাট', aliases: ['ফকিরহাট', 'fakirhat'] },
      { bn: 'মোল্লাহাট', aliases: ['মোল্লাহাট', 'mollahat'] },
      { bn: 'শরণখোলা', aliases: ['শরণখোলা', 'sarankhola'] },
    ],
  },
  {
    id: 'kushtia',
    bn: 'কুষ্টিয়া',
    en: 'Kushtia',
    division: 'khulna',
    aliases: ['কুষ্টিয়া', 'কুষ্টিয়া', 'kushtia'],
    thanas: [
      { bn: 'কুষ্টিয়া সদর', aliases: ['কুষ্টিয়া সদর'] },
      { bn: 'কুমারখালী', aliases: ['কুমারখালী', 'kumarkhali'] },
      { bn: 'খোকসা', aliases: ['খোকসা', 'khoksa'] },
      { bn: 'ভেড়ামারা', aliases: ['ভেড়ামারা', 'bheramara'] },
      { bn: 'মিরপুর', aliases: ['মিরপুর', 'mirpur', 'মিরপুর কুষ্টিয়া'] },
      { bn: 'দৌলতপুর', aliases: ['দৌলতপুর', 'daulatpur', 'দৌলতপুর কুষ্টিয়া'] },
    ],
  },
  {
    id: 'jhenaidah',
    bn: 'ঝিনাইদহ',
    en: 'Jhenaidah',
    division: 'khulna',
    aliases: ['ঝিনাইদহ', 'jhenaidah', 'jhenidah'],
    thanas: [
      { bn: 'ঝিনাইদহ সদর', aliases: ['ঝিনাইদহ সদর'] },
      { bn: 'শৈলকুপা', aliases: ['শৈলকুপা', 'shailkupa'] },
      { bn: 'কোটচাঁদপুর', aliases: ['কোটচাঁদপুর', 'kotchandpur'] },
      { bn: 'মহেশপুর', aliases: ['মহেশপুর', 'maheshpur'] },
      { bn: 'হরিণাকুণ্ডু', aliases: ['হরিণাকুণ্ডু', 'harinakundu'] },
    ],
  },
  {
    id: 'magura',
    bn: 'মাগুরা',
    en: 'Magura',
    division: 'khulna',
    aliases: ['মাগুরা', 'magura'],
    thanas: [
      { bn: 'মাগুরা সদর', aliases: ['মাগুরা সদর'] },
      { bn: 'মহম্মদপুর', aliases: ['মহম্মদপুর', 'mohammadpur magura'] },
      { bn: 'শালিখা', aliases: ['শালিখা', 'shalikha'] },
    ],
  },
  {
    id: 'narail',
    bn: 'নড়াইল',
    en: 'Narail',
    division: 'khulna',
    aliases: ['নড়াইল', 'নরাইল', 'narail'],
    thanas: [
      { bn: 'নড়াইল সদর', aliases: ['নড়াইল সদর'] },
      { bn: 'লোহাগড়া', aliases: ['লোহাগড়া', 'lohagara narail'] },
      { bn: 'কালিয়া', aliases: ['কালিয়া', 'kalia'] },
    ],
  },
  {
    id: 'chuadanga',
    bn: 'চুয়াডাঙ্গা',
    en: 'Chuadanga',
    division: 'khulna',
    aliases: ['চুয়াডাঙ্গা', 'চুয়াডাঙ্গা', 'chuadanga'],
    thanas: [
      { bn: 'চুয়াডাঙ্গা সদর', aliases: ['চুয়াডাঙ্গা সদর'] },
      { bn: 'আলমডাঙ্গা', aliases: ['আলমডাঙ্গা', 'alamdanga'] },
      { bn: 'দামুড়হুদা', aliases: ['দামুড়হুদা', 'damurhuda', 'দর্শনা', 'darshana'] },
      { bn: 'জীবননগর', aliases: ['জীবননগর', 'jibannagar'] },
    ],
  },
  {
    id: 'meherpur',
    bn: 'মেহেরপুর',
    en: 'Meherpur',
    division: 'khulna',
    aliases: ['মেহেরপুর', 'meherpur'],
    thanas: [
      { bn: 'মেহেরপুর সদর', aliases: ['মেহেরপুর সদর'] },
      { bn: 'গাংনী', aliases: ['গাংনী', 'gangni'] },
      { bn: 'মুজিবনগর', aliases: ['মুজিবনগর', 'mujibnagar'] },
    ],
  },

  // ===================== SYLHET DIVISION =====================
  {
    id: 'sylhet',
    bn: 'সিলেট',
    en: 'Sylhet',
    division: 'sylhet',
    aliases: ['সিলেট', 'sylhet'],
    thanas: [
      { bn: 'সিলেট সদর', aliases: ['সিলেট সদর', 'জিন্দাবাজার', 'zindabazar', 'আম্বরখানা', 'ambarkhana', 'চৌহাট্টা', 'সুবহানীঘাট', 'বন্দরবাজার', 'মদিনা মার্কেট', 'উপশহর'] },
      { bn: 'দক্ষিণ সুরমা', aliases: ['দক্ষিণ সুরমা', 'south surma', 'কদমতলী সিলেট'] },
      { bn: 'শাহপরান', aliases: ['শাহপরান', 'shahporan', 'টিলাগড়'] },
      { bn: 'বিয়ানীবাজার', aliases: ['বিয়ানীবাজার', 'beanibazar'] },
      { bn: 'গোলাপগঞ্জ', aliases: ['গোলাপগঞ্জ', 'golapganj'] },
      { bn: 'বিশ্বনাথ', aliases: ['বিশ্বনাথ', 'bishwanath'] },
      { bn: 'জকিগঞ্জ', aliases: ['জকিগঞ্জ', 'zakiganj'] },
      { bn: 'কানাইঘাট', aliases: ['কানাইঘাট', 'kanaighat'] },
      { bn: 'ফেঞ্চুগঞ্জ', aliases: ['ফেঞ্চুগঞ্জ', 'fenchuganj'] },
      { bn: 'ওসমানীনগর', aliases: ['ওসমানীনগর', 'osmaninagar'] },
      { bn: 'জৈন্তাপুর', aliases: ['জৈন্তাপুর', 'jaintiapur'] },
    ],
  },
  {
    id: 'moulvibazar',
    bn: 'মৌলভীবাজার',
    en: 'Moulvibazar',
    division: 'sylhet',
    aliases: ['মৌলভীবাজার', 'মৌলভিবাজার', 'moulvibazar', 'maulvibazar'],
    thanas: [
      { bn: 'শ্রীমঙ্গল', aliases: ['শ্রীমঙ্গল', 'sreemangal'] },
      { bn: 'মৌলভীবাজার সদর', aliases: ['মৌলভীবাজার সদর'] },
      { bn: 'কমলগঞ্জ', aliases: ['কমলগঞ্জ', 'kamalganj'] },
      { bn: 'কুলাউড়া', aliases: ['কুলাউড়া', 'kulaura'] },
      { bn: 'বড়লেখা', aliases: ['বড়লেখা', 'barlekha'] },
      { bn: 'রাজনগর', aliases: ['রাজনগর', 'rajnagar'] },
      { bn: 'জুড়ী', aliases: ['জুড়ী', 'juri'] },
    ],
  },
  {
    id: 'habiganj',
    bn: 'হবিগঞ্জ',
    en: 'Habiganj',
    division: 'sylhet',
    aliases: ['হবিগঞ্জ', 'habiganj'],
    thanas: [
      { bn: 'হবিগঞ্জ সদর', aliases: ['হবিগঞ্জ সদর', 'শায়েস্তাগঞ্জ', 'shayestaganj'] },
      { bn: 'মাধবপুর', aliases: ['মাধবপুর', 'madhabpur'] },
      { bn: 'চুনারুঘাট', aliases: ['চুনারুঘাট', 'chunarughat'] },
      { bn: 'নবীগঞ্জ', aliases: ['নবীগঞ্জ', 'nabiganj'] },
      { bn: 'বাহুবল', aliases: ['বাহুবল', 'bahubal'] },
      { bn: 'বানিয়াচং', aliases: ['বানিয়াচং', 'baniyachong'] },
    ],
  },
  {
    id: 'sunamganj',
    bn: 'সুনামগঞ্জ',
    en: 'Sunamganj',
    division: 'sylhet',
    aliases: ['সুনামগঞ্জ', 'sunamganj'],
    thanas: [
      { bn: 'সুনামগঞ্জ সদর', aliases: ['সুনামগঞ্জ সদর'] },
      { bn: 'ছাতক', aliases: ['ছাতক', 'chhatak'] },
      { bn: 'জগন্নাথপুর', aliases: ['জগন্নাথপুর', 'jagannathpur'] },
      { bn: 'দিরাই', aliases: ['দিরাই', 'derai'] },
      { bn: 'তাহিরপুর', aliases: ['তাহিরপুর', 'tahirpur'] },
      { bn: 'দোয়ারাবাজার', aliases: ['দোয়ারাবাজার', 'dowarabazar'] },
    ],
  },

  // ===================== RANGPUR DIVISION =====================
  {
    id: 'rangpur',
    bn: 'রংপুর',
    en: 'Rangpur',
    division: 'rangpur',
    aliases: ['রংপুর', 'রঙ্গপুর', 'rangpur'],
    thanas: [
      { bn: 'রংপুর সদর', aliases: ['রংপুর সদর', 'জাহাজ কোম্পানি', 'মডার্ন মোড়', 'তাজহাট'] },
      { bn: 'মিঠাপুকুর', aliases: ['মিঠাপুকুর', 'mithapukur'] },
      { bn: 'পীরগঞ্জ', aliases: ['পীরগঞ্জ', 'pirganj', 'পীরগঞ্জ রংপুর'] },
      { bn: 'বদরগঞ্জ', aliases: ['বদরগঞ্জ', 'badarganj'] },
      { bn: 'কাউনিয়া', aliases: ['কাউনিয়া', 'kaunia'] },
      { bn: 'গঙ্গাচড়া', aliases: ['গঙ্গাচড়া', 'gangachara'] },
      { bn: 'তারাগঞ্জ', aliases: ['তারাগঞ্জ', 'taraganj'] },
      { bn: 'পীরগাছা', aliases: ['পীরগাছা', 'pirgachha'] },
    ],
  },
  {
    id: 'dinajpur',
    bn: 'দিনাজপুর',
    en: 'Dinajpur',
    division: 'rangpur',
    aliases: ['দিনাজপুর', 'dinajpur'],
    thanas: [
      { bn: 'দিনাজপুর সদর', aliases: ['দিনাজপুর সদর'] },
      { bn: 'পার্বতীপুর', aliases: ['পার্বতীপুর', 'parbatipur'] },
      { bn: 'বিরামপুর', aliases: ['বিরামপুর', 'birampur'] },
      { bn: 'ফুলবাড়ী', aliases: ['ফুলবাড়ী দিনাজপুর', 'phulbari'] },
      { bn: 'বীরগঞ্জ', aliases: ['বীরগঞ্জ', 'birganj'] },
      { bn: 'হাকিমপুর', aliases: ['হাকিমপুর', 'হিলি', 'hili'] },
      { bn: 'সেতাবগঞ্জ', aliases: ['সেতাবগঞ্জ', 'বোচাগঞ্জ', 'bochaganj'] },
      { bn: 'কাহারোল', aliases: ['কাহারোল', 'kaharole'] },
    ],
  },
  {
    id: 'nilphamari',
    bn: 'নীলফামারী',
    en: 'Nilphamari',
    division: 'rangpur',
    aliases: ['নীলফামারী', 'নিলফামারি', 'nilphamari'],
    thanas: [
      { bn: 'সৈয়দপুর', aliases: ['সৈয়দপুর', 'saidpur'] },
      { bn: 'নীলফামারী সদর', aliases: ['নীলফামারী সদর'] },
      { bn: 'ডোমার', aliases: ['ডোমার', 'domar'] },
      { bn: 'জলঢাকা', aliases: ['জলঢাকা', 'jaldhaka'] },
      { bn: 'ডিমলা', aliases: ['ডিমলা', 'dimla'] },
      { bn: 'কিশোরগঞ্জ (নীলফামারী)', aliases: ['কিশোরগঞ্জ', 'কিশোরগঞ্জ নীলফামারী'] },
    ],
  },
  {
    id: 'gaibandha',
    bn: 'গাইবান্ধা',
    en: 'Gaibandha',
    division: 'rangpur',
    aliases: ['গাইবান্ধা', 'gaibandha'],
    thanas: [
      { bn: 'গাইবান্ধা সদর', aliases: ['গাইবান্ধা সদর'] },
      { bn: 'গোবিন্দগঞ্জ', aliases: ['গোবিন্দগঞ্জ', 'gobindaganj'] },
      { bn: 'পলাশবাড়ী', aliases: ['পলাশবাড়ী', 'palashbari'] },
      { bn: 'সুন্দরগঞ্জ', aliases: ['সুন্দরগঞ্জ', 'sundarganj'] },
      { bn: 'সাদুল্লাপুর', aliases: ['সাদুল্লাপুর', 'sadullapur'] },
      { bn: 'সাঘাটা', aliases: ['সাঘাটা', 'saghata'] },
    ],
  },
  {
    id: 'kurigram',
    bn: 'কুড়িগ্রাম',
    en: 'Kurigram',
    division: 'rangpur',
    aliases: ['কুড়িগ্রাম', 'কুরিগ্রাম', 'kurigram'],
    thanas: [
      { bn: 'কুড়িগ্রাম সদর', aliases: ['কুড়িগ্রাম সদর'] },
      { bn: 'নাগেশ্বরী', aliases: ['নাগেশ্বরী', 'nageshwari'] },
      { bn: 'উলিপুর', aliases: ['উলিপুর', 'ulipur'] },
      { bn: 'ভুরুঙ্গামারী', aliases: ['ভুরুঙ্গামারী', 'bhurungamari'] },
      { bn: 'রৌমারী', aliases: ['রৌমারী', 'raomari'] },
    ],
  },
  {
    id: 'lalmonirhat',
    bn: 'লালমনিরহাট',
    en: 'Lalmonirhat',
    division: 'rangpur',
    aliases: ['লালমনিরহাট', 'lalmonirhat'],
    thanas: [
      { bn: 'লালমনিরহাট সদর', aliases: ['লালমনিরহাট সদর'] },
      { bn: 'হাতীবান্ধা', aliases: ['হাতীবান্ধা', 'hatibandha'] },
      { bn: 'পাটগ্রাম', aliases: ['পাটগ্রাম', 'patgram', 'বুড়িমারী'] },
      { bn: 'কালীগঞ্জ (লালমনিরহাট)', aliases: ['কালীগঞ্জ', 'kaliganj', 'কালীগঞ্জ লালমনিরহাট'] },
      { bn: 'আদিতমারী', aliases: ['আদিতমারী', 'aditmari'] },
    ],
  },
  {
    id: 'thakurgaon',
    bn: 'ঠাকুরগাঁও',
    en: 'Thakurgaon',
    division: 'rangpur',
    aliases: ['ঠাকুরগাঁও', 'ঠাকুরগাও', 'thakurgaon'],
    thanas: [
      { bn: 'ঠাকুরগাঁও সদর', aliases: ['ঠাকুরগাঁও সদর'] },
      { bn: 'পীরগঞ্জ', aliases: ['পীরগঞ্জ', 'pirganj', 'পীরগঞ্জ ঠাকুরগাঁও'] },
      { bn: 'রাণীশংকৈল', aliases: ['রাণীশংকৈল', 'রানীশংকৈল', 'ranisankail'] },
      { bn: 'বালিয়াডাঙ্গী', aliases: ['বালিয়াডাঙ্গী', 'baliadangi'] },
    ],
  },
  {
    id: 'panchagarh',
    bn: 'পঞ্চগড়',
    en: 'Panchagarh',
    division: 'rangpur',
    aliases: ['পঞ্চগড়', 'পঞ্চগর', 'panchagarh'],
    thanas: [
      { bn: 'পঞ্চগড় সদর', aliases: ['পঞ্চগড় সদর'] },
      { bn: 'বোদা', aliases: ['বোদা', 'boda'] },
      { bn: 'তেঁতুলিয়া', aliases: ['তেঁতুলিয়া', 'tetulia', 'বাংলাবান্ধা'] },
      { bn: 'দেবীগঞ্জ', aliases: ['দেবীগঞ্জ', 'debiganj'] },
      { bn: 'আটোয়ারী', aliases: ['আটোয়ারী', 'atwari'] },
    ],
  },

  // ===================== MYMENSINGH DIVISION =====================
  {
    id: 'mymensingh',
    bn: 'ময়মনসিংহ',
    en: 'Mymensingh',
    division: 'mymensingh',
    aliases: ['ময়মনসিংহ', 'ময়মনসিংহ', 'mymensingh'],
    thanas: [
      { bn: 'ময়মনসিংহ সদর', aliases: ['ময়মনসিংহ সদর', 'গাঙ্গিনারপাড়', 'চরপাড়া', 'মাসকান্দা'] },
      { bn: 'ভালুকা', aliases: ['ভালুকা', 'bhaluka', 'হবিরবাড়ি'] },
      { bn: 'ত্রিশাল', aliases: ['ত্রিশাল', 'trishal'] },
      { bn: 'মুক্তাগাছা', aliases: ['মুক্তাগাছা', 'muktagacha'] },
      { bn: 'ফুলবাড়ীয়া', aliases: ['ফুলবাড়ীয়া', 'fulbaria'] },
      { bn: 'গফরগাঁও', aliases: ['গফরগাঁও', 'gaffargaon'] },
      { bn: 'ঈশ্বরগঞ্জ', aliases: ['ঈশ্বরগঞ্জ', 'ishwarganj'] },
      { bn: 'নান্দাইল', aliases: ['নান্দাইল', 'nandail'] },
      { bn: 'হালুয়াঘাট', aliases: ['হালুয়াঘাট', 'haluaghat'] },
      { bn: 'ফুলপুর', aliases: ['ফুলপুর', 'phulpur'] },
      { bn: 'গৌরীপুর', aliases: ['গৌরীপুর', 'gauripur'] },
    ],
  },
  {
    id: 'jamalpur',
    bn: 'জামালপুর',
    en: 'Jamalpur',
    division: 'mymensingh',
    aliases: ['জামালপুর', 'jamalpur'],
    thanas: [
      { bn: 'জামালপুর সদর', aliases: ['জামালপুর সদর'] },
      { bn: 'সরিষাবাড়ী', aliases: ['সরিষাবাড়ী', 'sarishabari'] },
      { bn: 'ইসলামপুর', aliases: ['ইসলামপুর', 'islampur'] },
      { bn: 'মেলান্দহ', aliases: ['মেলান্দহ', 'melandaha'] },
      { bn: 'দেওয়ানগঞ্জ', aliases: ['দেওয়ানগঞ্জ', 'dewanganj'] },
      { bn: 'মাদারগঞ্জ', aliases: ['মাদারগঞ্জ', 'madarganj'] },
      { bn: 'বকশীগঞ্জ', aliases: ['বকশীগঞ্জ', 'baksiganj'] },
    ],
  },
  {
    id: 'netrokona',
    bn: 'নেত্রকোনা',
    en: 'Netrokona',
    division: 'mymensingh',
    aliases: ['নেত্রকোনা', 'নেত্রকোণা', 'netrokona', 'netrakona'],
    thanas: [
      { bn: 'নেত্রকোনা সদর', aliases: ['নেত্রকোনা সদর'] },
      { bn: 'কেন্দুয়া', aliases: ['কেন্দুয়া', 'kendua'] },
      { bn: 'দুর্গাপুর', aliases: ['দুর্গাপুর', 'durgapur', 'দুর্গাপুর নেত্রকোনা', 'বিরিশিরি'] },
      { bn: 'মোহনগঞ্জ', aliases: ['মোহনগঞ্জ', 'mohanganj'] },
      { bn: 'পূর্বধলা', aliases: ['পূর্বধলা', 'purbadhala'] },
      { bn: 'বারহাট্টা', aliases: ['বারহাট্টা', 'barhatta'] },
    ],
  },
  {
    id: 'sherpur',
    bn: 'শেরপুর',
    en: 'Sherpur',
    division: 'mymensingh',
    aliases: ['শেরপুর', 'sherpur'],
    thanas: [
      { bn: 'শেরপুর সদর', aliases: ['শেরপুর সদর'] },
      { bn: 'নকলা', aliases: ['নকলা', 'nakla'] },
      { bn: 'নালিতাবাড়ী', aliases: ['নালিতাবাড়ী', 'nalitabari'] },
      { bn: 'শ্রীবরদী', aliases: ['শ্রীবরদী', 'sreebardi'] },
      { bn: 'ঝিনাইগাতী', aliases: ['ঝিনাইগাতী', 'jhenaigati'] },
    ],
  },

  // ===================== BARISHAL DIVISION =====================
  {
    id: 'barishal',
    bn: 'বরিশাল',
    en: 'Barishal',
    division: 'barishal',
    aliases: ['বরিশাল', 'barishal', 'barisal'],
    thanas: [
      { bn: 'বরিশাল সদর', aliases: ['বরিশাল সদর', 'নথুল্লাবাদ', 'সদর রোড বরিশাল', 'রুপাতলী'] },
      { bn: 'বাকেরগঞ্জ', aliases: ['বাকেরগঞ্জ', 'bakerganj'] },
      { bn: 'গৌরনদী', aliases: ['গৌরনদী', 'gaurnadi'] },
      { bn: 'বানারীপাড়া', aliases: ['বানারীপাড়া', 'banaripara'] },
      { bn: 'উজিরপুর', aliases: ['উজিরপুর', 'wazirpur'] },
      { bn: 'আগৈলঝাড়া', aliases: ['আগৈলঝাড়া', 'agailjhara'] },
      { bn: 'বাবুগঞ্জ', aliases: ['বাবুগঞ্জ', 'babuganj'] },
      { bn: 'মুলাদী', aliases: ['মুলাদী', 'muladi'] },
      { bn: 'হিজলা', aliases: ['হিজলা', 'hizla'] },
      { bn: 'মেহেন্দিগঞ্জ', aliases: ['মেহেন্দিগঞ্জ', 'mehendiganj'] },
    ],
  },
  {
    id: 'patuakhali',
    bn: 'পটুয়াখালী',
    en: 'Patuakhali',
    division: 'barishal',
    aliases: ['পটুয়াখালী', 'পটুয়াখালী', 'patuakhali'],
    thanas: [
      { bn: 'পটুয়াখালী সদর', aliases: ['পটুয়াখালী সদর'] },
      { bn: 'কলাপাড়া', aliases: ['কলাপাড়া', 'kalapara', 'কুয়াকাটা', 'kuakata', 'খেপুপাড়া'] },
      { bn: 'বাউফল', aliases: ['বাউফল', 'bauphal'] },
      { bn: 'গলাচিপা', aliases: ['গলাচিপা', 'galachipa'] },
      { bn: 'দশমিনা', aliases: ['দশমিনা', 'dashmina'] },
      { bn: 'দুমকী', aliases: ['দুমকী', 'dumki'] },
    ],
  },
  {
    id: 'bhola',
    bn: 'ভোলা',
    en: 'Bhola',
    division: 'barishal',
    aliases: ['ভোলা', 'bhola'],
    thanas: [
      { bn: 'ভোলা সদর', aliases: ['ভোলা সদর'] },
      { bn: 'চরফ্যাশন', aliases: ['চরফ্যাশন', 'charfasson'] },
      { bn: 'লালমোহন', aliases: ['লালমোহন', 'lalmohan'] },
      { bn: 'বোরহানউদ্দিন', aliases: ['বোরহানউদ্দিন', 'borhanuddin'] },
      { bn: 'তজুমদ্দিন', aliases: ['তজুমদ্দিন', 'tazumuddin'] },
      { bn: 'দৌলতখান', aliases: ['দৌলতখান', 'daulatkhan'] },
    ],
  },
  {
    id: 'pirojpur',
    bn: 'পিরোজপুর',
    en: 'Pirojpur',
    division: 'barishal',
    aliases: ['পিরোজপুর', 'pirojpur'],
    thanas: [
      { bn: 'পিরোজপুর সদর', aliases: ['পিরোজপুর সদর'] },
      { bn: 'মঠবাড়িয়া', aliases: ['মঠবাড়িয়া', 'mathbaria'] },
      { bn: 'ভাণ্ডারিয়া', aliases: ['ভাণ্ডারিয়া', 'ভান্ডারিয়া', 'bhandaria'] },
      { bn: 'নাজিরপুর', aliases: ['নাজিরপুর', 'nazirpur'] },
      { bn: 'স্বরূপকাঠি', aliases: ['স্বরূপকাঠি', 'নেছারাবাদ', 'swarupkathi'] },
      { bn: 'কাউখালী', aliases: ['কাউখালী', 'kaukhali', 'কাউখালী পিরোজপুর'] },
    ],
  },
  {
    id: 'jhalokati',
    bn: 'ঝালকাঠি',
    en: 'Jhalokati',
    division: 'barishal',
    aliases: ['ঝালকাঠি', 'ঝালকাঠী', 'jhalokati', 'jhalakathi'],
    thanas: [
      { bn: 'ঝালকাঠি সদর', aliases: ['ঝালকাঠি সদর'] },
      { bn: 'নলছিটি', aliases: ['নলছিটি', 'nalchity'] },
      { bn: 'রাজাপুর', aliases: ['রাজাপুর', 'rajapur'] },
      { bn: 'কাঁঠালিয়া', aliases: ['কাঁঠালিয়া', 'kathalia'] },
    ],
  },
  {
    id: 'barguna',
    bn: 'বরগুনা',
    en: 'Barguna',
    division: 'barishal',
    aliases: ['বরগুনা', 'barguna'],
    thanas: [
      { bn: 'বরগুনা সদর', aliases: ['বরগুনা সদর'] },
      { bn: 'আমতলী', aliases: ['আমতলী', 'amtali'] },
      { bn: 'পাথরঘাটা', aliases: ['পাথরঘাটা', 'patharghata'] },
      { bn: 'বেতাগী', aliases: ['বেতাগী', 'betagi'] },
      { bn: 'বামনা', aliases: ['বামনা', 'bamna'] },
    ],
  },
];

function normalizeGeoText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\u09dc/g, 'ড়')
    .replace(/\u09dd/g, 'ঢ়')
    .replace(/\u09df/g, 'য়')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/['’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesAlias(normText: string, alias: string): boolean {
  const a = normalizeGeoText(alias);
  if (!a) return false;
  // Pure ASCII English aliases require word boundary so "tala" doesn't match "atala" or "lama" in "islamabad"
  if (/^[a-z0-9.\s'-]+$/.test(a)) {
    const rx = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(a)}(?:$|[^a-z0-9])`, 'i');
    return rx.test(normText);
  }
  // Bengali aliases: require safe start/end boundary (not glued to another Bengali letter)
  const rx = new RegExp(
    `(?:^|[\\s,.;:/\\-–—()|০-৯0-9])${escapeRegExp(a)}(?=$|[\\s,.;:/\\-–—()|০-৯0-9]|এর|এ|তে|র|স্থ)`,
    'i'
  );
  if (rx.test(normText)) return true;
  // Fallback substring check for longer unique Bengali aliases (>= 5 chars) when user omits spaces
  if (a.length >= 5 && normText.includes(a)) return true;
  return false;
}

function extractExplicitLabelValue(normText: string, labels: string[]): string | null {
  const joined = labels.map(escapeRegExp).join('|');
  const rx = new RegExp(
    `(?:${joined})\\s*[:\\-–—=]\\s*([^,\\n;|()]{2,32})`,
    'i'
  );
  const m = normText.match(rx);
  if (!m) return null;
  const cleaned = m[1]
    .replace(/\s*(জেলা|district|dist\.?|থানা|উপজেলা|thana|upazila|ps|পোস্ট|post|রোড|road|বাসা|house).*$/i, '')
    .trim();
  if (cleaned.length < 2) return null;
  return cleaned;
}

export interface ParsedOrderLocation {
  matched: boolean;
  divisionId: DivisionId | null;
  divisionBn: string;
  districtId: string | null;
  districtBn: string;
  districtEn: string;
  thanaBn: string;
  confidence: 'exact_both' | 'district_only' | 'thana_inferred' | 'fallback_area' | 'unknown';
}

// Precompute sorted district aliases (longest first so "কক্সবাজার" beats shorter tokens)
const SORTED_DISTRICT_ALIASES: Array<{ def: DistrictDef; alias: string; len: number }> = (() => {
  const list: Array<{ def: DistrictDef; alias: string; len: number }> = [];
  for (const def of DISTRICT_DEFS) {
    for (const alias of def.aliases) {
      list.push({ def, alias, len: normalizeGeoText(alias).length });
    }
  }
  return list.sort((a, b) => b.len - a.len);
})();

// Precompute non-ambiguous thana aliases (longest first)
const AMBIGUOUS_THANA_KEYS = new Set([
  'মিরপুর',
  'mirpur',
  'কালীগঞ্জ',
  'kaliganj',
  'দৌলতপুর',
  'daulatpur',
  'শেরপুর',
  'sherpur',
  'পীরগঞ্জ',
  'pirganj',
  'কোতোয়ালী',
  'কোতোয়ালি',
  'kotwali',
  'সদর',
  'sadar',
  'শিবগঞ্জ',
  'shibganj',
  'দুর্গাপুর',
  'durgapur',
  'গৌরীপুর',
  'gauripur',
  'শ্রীপুর',
  'sreepur',
  'নবাবগঞ্জ',
  'nawabganj',
  'লোহাগড়া',
  'lohagara',
  'ফুলবাড়ী',
  'phulbari',
  'রায়পুর',
  'raipur',
  'বন্দর',
  'bandar',
  'কদমতলী',
  'kadamtali',
  'কোম্পানীগঞ্জ',
  'companiganj',
  'হোসেনপুর',
  'মেঘনা',
  'meghna',
  'কচুয়া',
  'kachua',
  'গাবতলী',
  'gabtali',
  'কাউখালী',
  'kaukhali',
  'কিশোরগঞ্জ',
]);

const SORTED_THANA_INDEX: Array<{
  def: DistrictDef;
  thanaBn: string;
  alias: string;
  len: number;
  ambiguous: boolean;
}> = (() => {
  const list: Array<{
    def: DistrictDef;
    thanaBn: string;
    alias: string;
    len: number;
    ambiguous: boolean;
  }> = [];
  for (const def of DISTRICT_DEFS) {
    for (const th of def.thanas) {
      for (const alias of th.aliases) {
        const norm = normalizeGeoText(alias);
        if (!norm || norm.length < 3) continue;
        list.push({
          def,
          thanaBn: th.bn,
          alias,
          len: norm.length,
          ambiguous: AMBIGUOUS_THANA_KEYS.has(norm),
        });
      }
    }
  }
  return list.sort((a, b) => b.len - a.len);
})();

export function parseOrderLocation(
  order: Pick<Order, 'address' | 'deliveryArea' | 'notes'>
): ParsedOrderLocation {
  const rawAddr = String(order.address || '').trim();
  const norm = normalizeGeoText(rawAddr);

  if (!norm || norm.length < 2) {
    if (order.deliveryArea === 'inside_dhaka') {
      return {
        matched: true,
        divisionId: 'dhaka',
        divisionBn: 'ঢাকা',
        districtId: 'dhaka',
        districtBn: 'ঢাকা',
        districtEn: 'Dhaka',
        thanaBn: 'অনির্দিষ্ট এলাকা',
        confidence: 'fallback_area',
      };
    }
    return {
      matched: false,
      divisionId: null,
      divisionBn: 'অজানা',
      districtId: null,
      districtBn: 'অজানা জেলা',
      districtEn: 'Unknown',
      thanaBn: 'অনির্দিষ্ট এলাকা',
      confidence: 'unknown',
    };
  }

  // 1. Check explicit "জেলা: ..." label first for highest precision
  let matchedDistrict: DistrictDef | null = null;
  const explicitDist = extractExplicitLabelValue(norm, ['জেলা', 'জেলা নাম', 'district', 'dist\\.?']);
  if (explicitDist) {
    for (const entry of SORTED_DISTRICT_ALIASES) {
      if (matchesAlias(explicitDist, entry.alias)) {
        matchedDistrict = entry.def;
        break;
      }
    }
  }

  // 2. Match any non-Dhaka district alias first (so "গাজীপুর", "সাভার", "চট্টগ্রাম, ঢাকা রোড" or "মিরপুর, কুষ্টিয়া" pick the real district!)
  if (!matchedDistrict) {
    for (const entry of SORTED_DISTRICT_ALIASES) {
      if (entry.def.id === 'dhaka') continue;
      if (matchesAlias(norm, entry.alias)) {
        matchedDistrict = entry.def;
        break;
      }
    }
  }

  // 3. If a non-Dhaka district was matched, look for a thana INSIDE that district first
  if (matchedDistrict) {
    const thanasSorted = [...matchedDistrict.thanas]
      .flatMap((t) => t.aliases.map((a) => ({ bn: t.bn, alias: a, len: normalizeGeoText(a).length })))
      .sort((a, b) => b.len - a.len);

    for (const th of thanasSorted) {
      if (matchesAlias(norm, th.alias)) {
        const div = DIVISION_MAP.get(matchedDistrict.division)!;
        return {
          matched: true,
          divisionId: matchedDistrict.division,
          divisionBn: div.bn,
          districtId: matchedDistrict.id,
          districtBn: matchedDistrict.bn,
          districtEn: matchedDistrict.en,
          thanaBn: th.bn,
          confidence: 'exact_both',
        };
      }
    }

    // Check explicit "থানা: ..." / "উপজেলা: ..." free-text inside this district
    const explicitThana = extractExplicitLabelValue(norm, [
      'থানা',
      'উপজেলা',
      'thana',
      'upazila',
      'p\\.?s\\.?',
    ]);
    if (explicitThana && !matchesAlias(explicitThana, matchedDistrict.bn)) {
      const div = DIVISION_MAP.get(matchedDistrict.division)!;
      return {
        matched: true,
        divisionId: matchedDistrict.division,
        divisionBn: div.bn,
        districtId: matchedDistrict.id,
        districtBn: matchedDistrict.bn,
        districtEn: matchedDistrict.en,
        thanaBn: explicitThana,
        confidence: 'exact_both',
      };
    }

    const div = DIVISION_MAP.get(matchedDistrict.division)!;
    return {
      matched: true,
      divisionId: matchedDistrict.division,
      divisionBn: div.bn,
      districtId: matchedDistrict.id,
      districtBn: matchedDistrict.bn,
      districtEn: matchedDistrict.en,
      thanaBn: `${matchedDistrict.bn} সদর / অনির্দিষ্ট`,
      confidence: 'district_only',
    };
  }

  // 4. No non-Dhaka district name found: check if Dhaka itself is explicitly mentioned
  const dhakaDef = DISTRICT_DEFS[0];
  const hasExplicitDhaka = dhakaDef.aliases.some((a) => matchesAlias(norm, a));

  if (hasExplicitDhaka) {
    // Check Dhaka thanas longest-first
    const dhakaThanas = dhakaDef.thanas
      .flatMap((t) => t.aliases.map((a) => ({ bn: t.bn, alias: a, len: normalizeGeoText(a).length })))
      .sort((a, b) => b.len - a.len);
    for (const th of dhakaThanas) {
      if (matchesAlias(norm, th.alias)) {
        return {
          matched: true,
          divisionId: 'dhaka',
          divisionBn: 'ঢাকা',
          districtId: 'dhaka',
          districtBn: 'ঢাকা',
          districtEn: 'Dhaka',
          thanaBn: th.bn,
          confidence: 'exact_both',
        };
      }
    }
    const explicitThana = extractExplicitLabelValue(norm, ['থানা', 'উপজেলা', 'thana', 'upazila', 'p\\.?s\\.?']);
    return {
      matched: true,
      divisionId: 'dhaka',
      divisionBn: 'ঢাকা',
      districtId: 'dhaka',
      districtBn: 'ঢাকা',
      districtEn: 'Dhaka',
      thanaBn: explicitThana || 'ঢাকা (অনির্দিষ্ট এলাকা)',
      confidence: explicitThana ? 'exact_both' : 'district_only',
    };
  }

  // 5. Try inferring district from any unique (non-ambiguous) thana/upazila name
  for (const item of SORTED_THANA_INDEX) {
    if (item.ambiguous) continue;
    if (matchesAlias(norm, item.alias)) {
      const div = DIVISION_MAP.get(item.def.division)!;
      return {
        matched: true,
        divisionId: item.def.division,
        divisionBn: div.bn,
        districtId: item.def.id,
        districtBn: item.def.bn,
        districtEn: item.def.en,
        thanaBn: item.thanaBn,
        confidence: 'thana_inferred',
      };
    }
  }

  // 6. Check ambiguous thanas ONLY if order deliveryArea hints Dhaka or no district clue exists
  if (order.deliveryArea === 'inside_dhaka') {
    const dhakaThanas = dhakaDef.thanas
      .flatMap((t) => t.aliases.map((a) => ({ bn: t.bn, alias: a, len: normalizeGeoText(a).length })))
      .sort((a, b) => b.len - a.len);
    for (const th of dhakaThanas) {
      if (matchesAlias(norm, th.alias)) {
        return {
          matched: true,
          divisionId: 'dhaka',
          divisionBn: 'ঢাকা',
          districtId: 'dhaka',
          districtBn: 'ঢাকা',
          districtEn: 'Dhaka',
          thanaBn: th.bn,
          confidence: 'thana_inferred',
        };
      }
    }
    return {
      matched: true,
      divisionId: 'dhaka',
      divisionBn: 'ঢাকা',
      districtId: 'dhaka',
      districtBn: 'ঢাকা',
      districtEn: 'Dhaka',
      thanaBn: 'ঢাকা (অনির্দিষ্ট এলাকা)',
      confidence: 'fallback_area',
    };
  }

  return {
    matched: false,
    divisionId: null,
    divisionBn: 'অজানা',
    districtId: null,
    districtBn: 'অজানা জেলা',
    districtEn: 'Unknown',
    thanaBn: 'অনির্দিষ্ট এলাকা',
    confidence: 'unknown',
  };
}

// =========================================================================
// AGGREGATION & AUDIENCE ANALYTICS
// =========================================================================

export type GeoChannelFilter = 'all' | 'retail' | 'wholesale';

export interface GeoTopProductStat {
  productName: string;
  orders: number;
  qty: number;
  revenue: number;
  wholesaleOrders: number;
  sharePct: number;
}

export interface GeoThanaStats {
  key: string; // `${districtId}::${thanaBn}`
  divisionId: DivisionId | null;
  divisionBn: string;
  districtId: string;
  districtBn: string;
  districtEn: string;
  thanaBn: string;
  orderCount: number;
  sharePct: number;
  revenue: number;
  revenueSharePct: number;
  deliveredCount: number;
  cancelledCount: number;
  deliveryRatePct: number;
  retailOrders: number;
  wholesaleOrders: number;
  wholesaleSharePct: number;
  retailRevenue: number;
  wholesaleRevenue: number;
  topProduct: string;
  topProducts: GeoTopProductStat[];
}

export interface GeoDistrictStats {
  districtId: string;
  districtBn: string;
  districtEn: string;
  divisionId: DivisionId | null;
  divisionBn: string;
  orderCount: number;
  sharePct: number;
  revenue: number;
  revenueSharePct: number;
  avgOrderValue: number;
  deliveredCount: number;
  cancelledCount: number;
  deliveryRatePct: number;
  retailOrders: number;
  wholesaleOrders: number;
  wholesaleSharePct: number;
  retailRevenue: number;
  wholesaleRevenue: number;
  topProduct: string;
  topWholesaleProduct: string;
  topProducts: GeoTopProductStat[];
  topWholesaleProducts: GeoTopProductStat[];
  thanas: GeoThanaStats[];
}

export interface GeoDivisionStats {
  divisionId: DivisionId | 'unknown';
  divisionBn: string;
  orderCount: number;
  sharePct: number;
  revenue: number;
  retailOrders: number;
  wholesaleOrders: number;
  wholesaleSharePct: number;
}

export interface GeoProductAreaItem {
  label: string;
  subLabel?: string;
  orders: number;
  qty: number;
  revenue: number;
  wholesaleOrders: number;
  sharePct: number;
}

export interface GeoProductMatrixRow {
  productName: string;
  orderCount: number;
  totalQty: number;
  revenue: number;
  retailOrders: number;
  wholesaleOrders: number;
  wholesaleSharePct: number;
  topDistrict: GeoProductAreaItem | null;
  topThana: GeoProductAreaItem | null;
  topWholesaleDistrict: GeoProductAreaItem | null;
  districts: GeoProductAreaItem[];
  thanas: GeoProductAreaItem[];
}

export interface GeoUnmatchedSample {
  orderId: string;
  orderCode: string;
  customerName: string;
  address: string;
  channel: 'retail' | 'wholesale';
  totalAmount: number;
}

export interface GeoAnalyticsResult {
  totalOrders: number;
  activeOrders: number;
  cancelledOrders: number;
  recognizedOrders: number;
  unknownOrders: number;
  recognitionRatePct: number;
  totalRevenue: number;
  retailOrders: number;
  wholesaleOrders: number;
  retailRevenue: number;
  wholesaleRevenue: number;
  wholesaleSharePct: number;
  uniqueDistricts: number;
  uniqueThanas: number;
  topDistrict: GeoDistrictStats | null;
  topThana: GeoThanaStats | null;
  topWholesaleDistrict: GeoDistrictStats | null;
  topWholesaleThana: GeoThanaStats | null;
  divisions: GeoDivisionStats[];
  districts: GeoDistrictStats[];
  thanas: GeoThanaStats[];
  productMatrix: GeoProductMatrixRow[];
  productNames: string[];
  unmatchedSamples: GeoUnmatchedSample[];
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

interface InternalOrderGeo {
  order: Order;
  channel: 'retail' | 'wholesale';
  loc: ParsedOrderLocation;
  items: Array<{ productName: string; qty: number; lineRev: number }>;
  revenue: number;
  isCancelled: boolean;
  isDelivered: boolean;
}

export function analyzeOrderGeography(params: {
  orders: Order[];
  products: Product[];
  financeConfig?: ProfitLossConfig | null;
  channelFilter?: GeoChannelFilter;
  productFilter?: string;
}): GeoAnalyticsResult {
  const {
    orders,
    products,
    financeConfig,
    channelFilter = 'all',
    productFilter = '',
  } = params;

  const productFilterNorm = normalizeGeoText(productFilter);
  const allProductNamesSet = new Set<string>();

  // Step 1: Parse every order's channel & geography (excluding cancelled orders from sales ratios, while tracking cancelledCount)
  const parsedOrders: InternalOrderGeo[] = [];

  for (const order of orders) {
    const items = getEffectiveOrderItems(order);
    const weightInfo = summarizeOrderWeight(items, products);
    const override = financeConfig?.orderOverrides?.[order.id];
    const deliveryMode = detectOrderDeliveryMode(order, override);
    const channel = detectOrderChannel(order, items, weightInfo.totalKg, deliveryMode, override);
    const loc = parseOrderLocation(order);

    const mappedItems = items.map((it) => {
      const name = String(it.productName || 'পণ্য').trim() || 'পণ্য';
      if (order.status !== 'cancelled') allProductNamesSet.add(name);
      const qty = Math.max(0, Number(it.quantity) || 0);
      const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
      return {
        productName: name,
        qty,
        lineRev: Math.round(qty * unitPrice),
      };
    });

    if (channelFilter !== 'all' && channel !== channelFilter) continue;

    if (productFilterNorm) {
      const hasMatch = mappedItems.some(
        (it) => normalizeGeoText(it.productName) === productFilterNorm
      );
      if (!hasMatch) continue;
    }

    parsedOrders.push({
      order,
      channel,
      loc,
      items: mappedItems,
      revenue: Math.max(0, Math.round(Number(order.totalAmount) || 0)),
      isCancelled: order.status === 'cancelled',
      isDelivered: order.status === 'delivered',
    });
  }

  const active = parsedOrders.filter((p) => !p.isCancelled);
  const cancelledOrders = parsedOrders.length - active.length;
  const recognized = active.filter((p) => p.loc.matched);
  const unknown = active.filter((p) => !p.loc.matched);
  const totalRevenue = active.reduce((s, p) => s + p.revenue, 0);
  const retailList = active.filter((p) => p.channel === 'retail');
  const wholesaleList = active.filter((p) => p.channel === 'wholesale');
  const retailRevenue = retailList.reduce((s, p) => s + p.revenue, 0);
  const wholesaleRevenue = wholesaleList.reduce((s, p) => s + p.revenue, 0);

  // Aggregation maps
  interface ProdAcc {
    productName: string;
    orders: number;
    qty: number;
    revenue: number;
    wholesaleOrders: number;
  }
  interface ThanaAcc {
    key: string;
    divisionId: DivisionId | null;
    divisionBn: string;
    districtId: string;
    districtBn: string;
    districtEn: string;
    thanaBn: string;
    orderCount: number;
    revenue: number;
    deliveredCount: number;
    cancelledCount: number;
    retailOrders: number;
    wholesaleOrders: number;
    retailRevenue: number;
    wholesaleRevenue: number;
    products: Map<string, ProdAcc>;
  }
  interface DistrictAcc {
    districtId: string;
    districtBn: string;
    districtEn: string;
    divisionId: DivisionId | null;
    divisionBn: string;
    orderCount: number;
    revenue: number;
    deliveredCount: number;
    cancelledCount: number;
    retailOrders: number;
    wholesaleOrders: number;
    retailRevenue: number;
    wholesaleRevenue: number;
    products: Map<string, ProdAcc>;
    wholesaleProducts: Map<string, ProdAcc>;
    thanas: Map<string, ThanaAcc>;
  }

  const divisionMap = new Map<
    DivisionId | 'unknown',
    {
      divisionId: DivisionId | 'unknown';
      divisionBn: string;
      orderCount: number;
      revenue: number;
      retailOrders: number;
      wholesaleOrders: number;
    }
  >();
  const districtMap = new Map<string, DistrictAcc>();
  const productMatrixMap = new Map<
    string,
    {
      productName: string;
      orderCount: number;
      totalQty: number;
      revenue: number;
      retailOrders: number;
      wholesaleOrders: number;
      districts: Map<string, GeoProductAreaItem>;
      thanas: Map<string, GeoProductAreaItem>;
      wholesaleDistricts: Map<string, GeoProductAreaItem>;
    }
  >();

  // Helper to get or create district accumulator
  const ensureDistrict = (loc: ParsedOrderLocation): DistrictAcc => {
    const id = loc.districtId || 'unknown';
    let acc = districtMap.get(id);
    if (!acc) {
      acc = {
        districtId: id,
        districtBn: loc.districtBn,
        districtEn: loc.districtEn,
        divisionId: loc.divisionId,
        divisionBn: loc.divisionBn,
        orderCount: 0,
        revenue: 0,
        deliveredCount: 0,
        cancelledCount: 0,
        retailOrders: 0,
        wholesaleOrders: 0,
        retailRevenue: 0,
        wholesaleRevenue: 0,
        products: new Map(),
        wholesaleProducts: new Map(),
        thanas: new Map(),
      };
      districtMap.set(id, acc);
    }
    return acc;
  };

  for (const row of parsedOrders) {
    const distId = row.loc.matched ? row.loc.districtId! : 'unknown';
    const dAcc = ensureDistrict(row.loc);
    const thanaKey = `${distId}::${row.loc.thanaBn}`;
    let tAcc = dAcc.thanas.get(thanaKey);
    if (!tAcc) {
      tAcc = {
        key: thanaKey,
        divisionId: row.loc.divisionId,
        divisionBn: row.loc.divisionBn,
        districtId: distId,
        districtBn: row.loc.districtBn,
        districtEn: row.loc.districtEn,
        thanaBn: row.loc.thanaBn,
        orderCount: 0,
        revenue: 0,
        deliveredCount: 0,
        cancelledCount: 0,
        retailOrders: 0,
        wholesaleOrders: 0,
        retailRevenue: 0,
        wholesaleRevenue: 0,
        products: new Map(),
      };
      dAcc.thanas.set(thanaKey, tAcc);
    }

    if (row.isCancelled) {
      dAcc.cancelledCount += 1;
      tAcc.cancelledCount += 1;
      continue;
    }

    // Division
    const divId: DivisionId | 'unknown' = row.loc.divisionId || 'unknown';
    let divAcc = divisionMap.get(divId);
    if (!divAcc) {
      divAcc = {
        divisionId: divId,
        divisionBn: row.loc.divisionBn,
        orderCount: 0,
        revenue: 0,
        retailOrders: 0,
        wholesaleOrders: 0,
      };
      divisionMap.set(divId, divAcc);
    }
    divAcc.orderCount += 1;
    divAcc.revenue += row.revenue;
    if (row.channel === 'wholesale') divAcc.wholesaleOrders += 1;
    else divAcc.retailOrders += 1;

    // District & Thana
    dAcc.orderCount += 1;
    dAcc.revenue += row.revenue;
    tAcc.orderCount += 1;
    tAcc.revenue += row.revenue;
    if (row.isDelivered) {
      dAcc.deliveredCount += 1;
      tAcc.deliveredCount += 1;
    }
    if (row.channel === 'wholesale') {
      dAcc.wholesaleOrders += 1;
      dAcc.wholesaleRevenue += row.revenue;
      tAcc.wholesaleOrders += 1;
      tAcc.wholesaleRevenue += row.revenue;
    } else {
      dAcc.retailOrders += 1;
      dAcc.retailRevenue += row.revenue;
      tAcc.retailOrders += 1;
      tAcc.retailRevenue += row.revenue;
    }

    // Products inside district / thana / productMatrix
    const seenProductsInOrder = new Set<string>();
    for (const it of row.items) {
      const pKey = normalizeGeoText(it.productName);
      if (productFilterNorm && pKey !== productFilterNorm) continue;

      const addProd = (map: Map<string, ProdAcc>) => {
        let p = map.get(pKey);
        if (!p) {
          p = {
            productName: it.productName,
            orders: 0,
            qty: 0,
            revenue: 0,
            wholesaleOrders: 0,
          };
          map.set(pKey, p);
        }
        p.orders += 1;
        p.qty = Math.round((p.qty + it.qty) * 1000) / 1000;
        p.revenue += it.lineRev;
        if (row.channel === 'wholesale') p.wholesaleOrders += 1;
      };

      addProd(dAcc.products);
      if (row.channel === 'wholesale') addProd(dAcc.wholesaleProducts);
      addProd(tAcc.products);

      // Product Matrix
      let pm = productMatrixMap.get(pKey);
      if (!pm) {
        pm = {
          productName: it.productName,
          orderCount: 0,
          totalQty: 0,
          revenue: 0,
          retailOrders: 0,
          wholesaleOrders: 0,
          districts: new Map(),
          thanas: new Map(),
          wholesaleDistricts: new Map(),
        };
        productMatrixMap.set(pKey, pm);
      }
      if (!seenProductsInOrder.has(pKey)) {
        seenProductsInOrder.add(pKey);
        pm.orderCount += 1;
        if (row.channel === 'wholesale') pm.wholesaleOrders += 1;
        else pm.retailOrders += 1;
      }
      pm.totalQty = Math.round((pm.totalQty + it.qty) * 1000) / 1000;
      pm.revenue += it.lineRev;

      const bumpArea = (
        map: Map<string, GeoProductAreaItem>,
        key: string,
        label: string,
        subLabel?: string
      ) => {
        let a = map.get(key);
        if (!a) {
          a = { label, subLabel, orders: 0, qty: 0, revenue: 0, wholesaleOrders: 0, sharePct: 0 };
          map.set(key, a);
        }
        a.orders += 1;
        a.qty = Math.round((a.qty + it.qty) * 1000) / 1000;
        a.revenue += it.lineRev;
        if (row.channel === 'wholesale') a.wholesaleOrders += 1;
      };

      if (row.loc.matched) {
        bumpArea(pm.districts, distId, row.loc.districtBn, row.loc.divisionBn);
        bumpArea(pm.thanas, thanaKey, row.loc.thanaBn, row.loc.districtBn);
        if (row.channel === 'wholesale') {
          bumpArea(pm.wholesaleDistricts, distId, row.loc.districtBn, row.loc.divisionBn);
        }
      }
    }
  }

  const finalizeTopProds = (map: Map<string, ProdAcc>, totalOrdersInScope: number): GeoTopProductStat[] =>
    Array.from(map.values())
      .sort((a, b) => b.orders - a.orders || b.revenue - a.revenue)
      .slice(0, 6)
      .map((p) => ({
        ...p,
        sharePct: pct(p.orders, totalOrdersInScope),
      }));

  // Finalize divisions
  const divisions: GeoDivisionStats[] = Array.from(divisionMap.values())
    .filter((d) => d.orderCount > 0)
    .sort((a, b) => b.orderCount - a.orderCount || b.revenue - a.revenue)
    .map((d) => ({
      ...d,
      sharePct: pct(d.orderCount, active.length),
      wholesaleSharePct: pct(d.wholesaleOrders, d.orderCount),
    }));

  // Finalize districts & flat thanas (exclude unknown from ranked targeting lists)
  const districts: GeoDistrictStats[] = [];
  const allThanas: GeoThanaStats[] = [];

  for (const dAcc of districtMap.values()) {
    if (dAcc.districtId === 'unknown' || dAcc.orderCount === 0) continue;

    const thanasList: GeoThanaStats[] = Array.from(dAcc.thanas.values())
      .filter((t) => t.orderCount > 0)
      .sort((a, b) => b.orderCount - a.orderCount || b.revenue - a.revenue)
      .map((t) => {
        const topProducts = finalizeTopProds(t.products, t.orderCount);
        const totalWithCancel = t.orderCount + t.cancelledCount;
        const item: GeoThanaStats = {
          key: t.key,
          divisionId: t.divisionId,
          divisionBn: t.divisionBn,
          districtId: t.districtId,
          districtBn: t.districtBn,
          districtEn: t.districtEn,
          thanaBn: t.thanaBn,
          orderCount: t.orderCount,
          sharePct: pct(t.orderCount, recognized.length || active.length),
          revenue: t.revenue,
          revenueSharePct: pct(t.revenue, totalRevenue),
          deliveredCount: t.deliveredCount,
          cancelledCount: t.cancelledCount,
          deliveryRatePct: totalWithCancel > 0 ? pct(t.deliveredCount, t.deliveredCount + t.cancelledCount) : 0,
          retailOrders: t.retailOrders,
          wholesaleOrders: t.wholesaleOrders,
          wholesaleSharePct: pct(t.wholesaleOrders, t.orderCount),
          retailRevenue: t.retailRevenue,
          wholesaleRevenue: t.wholesaleRevenue,
          topProduct: topProducts[0]?.productName || '—',
          topProducts,
        };
        allThanas.push(item);
        return item;
      });

    const topProducts = finalizeTopProds(dAcc.products, dAcc.orderCount);
    const topWholesaleProducts = finalizeTopProds(dAcc.wholesaleProducts, dAcc.wholesaleOrders);
    const settled = dAcc.deliveredCount + dAcc.cancelledCount;

    districts.push({
      districtId: dAcc.districtId,
      districtBn: dAcc.districtBn,
      districtEn: dAcc.districtEn,
      divisionId: dAcc.divisionId,
      divisionBn: dAcc.divisionBn,
      orderCount: dAcc.orderCount,
      sharePct: pct(dAcc.orderCount, recognized.length || active.length),
      revenue: dAcc.revenue,
      revenueSharePct: pct(dAcc.revenue, totalRevenue),
      avgOrderValue: dAcc.orderCount > 0 ? Math.round(dAcc.revenue / dAcc.orderCount) : 0,
      deliveredCount: dAcc.deliveredCount,
      cancelledCount: dAcc.cancelledCount,
      deliveryRatePct: settled > 0 ? pct(dAcc.deliveredCount, settled) : 0,
      retailOrders: dAcc.retailOrders,
      wholesaleOrders: dAcc.wholesaleOrders,
      wholesaleSharePct: pct(dAcc.wholesaleOrders, dAcc.orderCount),
      retailRevenue: dAcc.retailRevenue,
      wholesaleRevenue: dAcc.wholesaleRevenue,
      topProduct: topProducts[0]?.productName || '—',
      topWholesaleProduct: topWholesaleProducts[0]?.productName || '—',
      topProducts,
      topWholesaleProducts,
      thanas: thanasList,
    });
  }

  districts.sort((a, b) => b.orderCount - a.orderCount || b.revenue - a.revenue);
  allThanas.sort((a, b) => b.orderCount - a.orderCount || b.revenue - a.revenue);

  // Finalize product matrix
  const productMatrix: GeoProductMatrixRow[] = Array.from(productMatrixMap.values())
    .sort((a, b) => b.orderCount - a.orderCount || b.revenue - a.revenue)
    .map((pm) => {
      const distSum = Array.from(pm.districts.values()).reduce((s, d) => s + d.orders, 0);
      const thanaSum = Array.from(pm.thanas.values()).reduce((s, d) => s + d.orders, 0);
      const wsSum = Array.from(pm.wholesaleDistricts.values()).reduce((s, d) => s + d.orders, 0);

      const dList = Array.from(pm.districts.values())
        .sort((a, b) => b.orders - a.orders || b.qty - a.qty)
        .map((d) => ({ ...d, sharePct: pct(d.orders, distSum) }));
      const tList = Array.from(pm.thanas.values())
        .sort((a, b) => b.orders - a.orders || b.qty - a.qty)
        .map((t) => ({ ...t, sharePct: pct(t.orders, thanaSum) }));
      const wsList = Array.from(pm.wholesaleDistricts.values())
        .sort((a, b) => b.orders - a.orders || b.qty - a.qty)
        .map((w) => ({ ...w, sharePct: pct(w.orders, wsSum) }));

      return {
        productName: pm.productName,
        orderCount: pm.orderCount,
        totalQty: pm.totalQty,
        revenue: pm.revenue,
        retailOrders: pm.retailOrders,
        wholesaleOrders: pm.wholesaleOrders,
        wholesaleSharePct: pct(pm.wholesaleOrders, pm.orderCount),
        topDistrict: dList[0] || null,
        topThana: tList[0] || null,
        topWholesaleDistrict: wsList[0] || null,
        districts: dList,
        thanas: tList,
      };
    });

  const topWholesaleDistrict =
    [...districts]
      .filter((d) => d.wholesaleOrders > 0)
      .sort((a, b) => b.wholesaleOrders - a.wholesaleOrders || b.wholesaleRevenue - a.wholesaleRevenue)[0] ||
    null;

  const topWholesaleThana =
    [...allThanas]
      .filter((t) => t.wholesaleOrders > 0)
      .sort((a, b) => b.wholesaleOrders - a.wholesaleOrders || b.wholesaleRevenue - a.wholesaleRevenue)[0] ||
    null;

  const unmatchedSamples: GeoUnmatchedSample[] = unknown.slice(0, 12).map((u) => ({
    orderId: u.order.id,
    orderCode: u.order.orderCode,
    customerName: u.order.customerName,
    address: String(u.order.address || '').trim() || '(ঠিকানা ফাঁকা)',
    channel: u.channel,
    totalAmount: u.revenue,
  }));

  return {
    totalOrders: parsedOrders.length,
    activeOrders: active.length,
    cancelledOrders,
    recognizedOrders: recognized.length,
    unknownOrders: unknown.length,
    recognitionRatePct: pct(recognized.length, active.length),
    totalRevenue,
    retailOrders: retailList.length,
    wholesaleOrders: wholesaleList.length,
    retailRevenue,
    wholesaleRevenue,
    wholesaleSharePct: pct(wholesaleList.length, active.length),
    uniqueDistricts: districts.length,
    uniqueThanas: allThanas.filter((t) => !t.thanaBn.includes('অনির্দিষ্ট')).length,
    topDistrict: districts[0] || null,
    topThana: allThanas.find((t) => !t.thanaBn.includes('অনির্দিষ্ট')) || allThanas[0] || null,
    topWholesaleDistrict,
    topWholesaleThana,
    divisions,
    districts,
    thanas: allThanas,
    productMatrix,
    productNames: Array.from(allProductNamesSet).sort((a, b) => a.localeCompare(b)),
    unmatchedSamples,
  };
}

/** Builds a clean, copy-ready audience targeting summary for Meta/Facebook Ads Manager. */
export function buildAudienceTargetingCopyText(
  analytics: GeoAnalyticsResult,
  opts: {
    mode: GeoChannelFilter;
    productFilter?: string;
    dateLabel?: string;
  }
): string {
  const titleMap: Record<GeoChannelFilter, string> = {
    all: 'সব অর্ডার (রিটেল + পাইকার)',
    retail: 'রিটেল অর্ডার',
    wholesale: 'পাইকার / হোলসেল অর্ডার',
  };
  const lines: string[] = [];
  lines.push(`📍 অডিয়েন্স টার্গেটিং সারাংশ — ${titleMap[opts.mode]}`);
  if (opts.dateLabel) lines.push(`সময়সীমা: ${opts.dateLabel}`);
  if (opts.productFilter) lines.push(`পণ্য: ${opts.productFilter}`);
  lines.push('');

  const topDistricts = (
    opts.mode === 'wholesale'
      ? [...analytics.districts]
          .filter((d) => d.wholesaleOrders > 0)
          .sort((a, b) => b.wholesaleOrders - a.wholesaleOrders)
      : analytics.districts
  ).slice(0, 10);

  if (topDistricts.length > 0) {
    lines.push('শীর্ষ জেলাসমূহ:');
    topDistricts.forEach((d, idx) => {
      const cnt = opts.mode === 'wholesale' ? d.wholesaleOrders : d.orderCount;
      const ratio = opts.mode === 'wholesale' ? pct(d.wholesaleOrders, analytics.wholesaleOrders) : d.sharePct;
      lines.push(`${idx + 1}. ${d.districtBn} (${d.districtEn}) — ${cnt}টি অর্ডার (${ratio}%)`);
    });
    lines.push('');
    lines.push(`Meta Ads কপি (English): ${topDistricts.map((d) => `${d.districtEn}, Bangladesh`).join('; ')}`);
  }

  const topThanas = (
    opts.mode === 'wholesale'
      ? [...analytics.thanas]
          .filter((t) => t.wholesaleOrders > 0 && !t.thanaBn.includes('অনির্দিষ্ট'))
          .sort((a, b) => b.wholesaleOrders - a.wholesaleOrders)
      : analytics.thanas.filter((t) => !t.thanaBn.includes('অনির্দিষ্ট'))
  ).slice(0, 10);

  if (topThanas.length > 0) {
    lines.push('');
    lines.push('শীর্ষ থানা / এলাকা:');
    topThanas.forEach((t, idx) => {
      const cnt = opts.mode === 'wholesale' ? t.wholesaleOrders : t.orderCount;
      lines.push(`${idx + 1}. ${t.thanaBn}, ${t.districtBn} — ${cnt}টি (${t.topProduct})`);
    });
  }

  return lines.join('\n');
}
