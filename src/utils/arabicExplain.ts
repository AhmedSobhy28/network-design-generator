/**
 * Arabic one-line explanation of Cisco config commands.
 * Built from a fixed table of patterns (no AI). The wording still needs a native-speaker check.
 */
const RULES: Array<[RegExp, (m: RegExpExecArray) => string]> = [
  [/^hostname (\S+)/, (m) => `بيسمّي الجهاز ${m[1]} عشان الاسم يظهر في الـ prompt.`],
  [/^no ip domain-lookup/, () => 'بيمنع الجهاز يحاول يترجم أي كلمة غلط لعنوان ويعلّق.'],
  [/^enable secret /, () => 'باسورد مشفّر للدخول على وضع الـ privileged. غيّر CHANGE_ME.'],
  [/^enable password /, () => 'باسورد للدخول على وضع الـ privileged (غير مشفّر). غيّر CHANGE_ME.'],
  [/^service password-encryption/, () => 'بيخبّي الباسوردات في الكونفيج بدل ما تظهر نص عادي.'],
  [/^ip domain-name (\S+)/, (m) => `بيحدد اسم الدومين ${m[1]}، ومطلوب قبل عمل مفاتيح SSH.`],
  [/^username (\S+) secret /, (m) => `بيعمل يوزر محلي اسمه ${m[1]} بباسورد مشفّر. غيّر CHANGE_ME.`],
  [/^crypto key generate rsa/, () => 'بيعمل مفتاح التشفير اللي SSH محتاجه.'],
  [/^ip ssh version 2/, () => 'بيشغّل SSH نسخة 2 بس.'],
  [/^line console 0/, () => 'بيفتح إعدادات كابل الكونسول.'],
  [/^line vty /, () => 'بيفتح إعدادات الدخول عن بُعد (telnet/SSH).'],
  [/^logging synchronous/, () => 'بيمنع رسائل الـ log إنها تقطع كلامك وانت بتكتب.'],
  [/^exec-timeout 10 0/, () => 'بيطلّعك من الجلسة لو سكتّ 10 دقايق.'],
  [/^login local/, () => 'بيطلب اليوزر المحلي عند الدخول.'],
  [/^transport input ssh/, () => 'بيسمح بالدخول عن بُعد بـ SSH بس (مش telnet).'],
  [/^interface range (.+)/, (m) => `بيدخل على مجموعة بورتات مرة واحدة: ${m[1]}.`],
  [/^interface Vlan(\d+)/, (m) => `بيدخل على الواجهة الافتراضية لـ VLAN ${m[1]}.`],
  [/^interface (\S+)/, (m) => `بيدخل على البورت ${m[1]} عشان يضبطه.`],
  [/^description (.+)/, (m) => `وصف للبورت للتوضيح بس: ${m[1]}.`],
  [/^ip address (\S+) (\S+)/, (m) => `بيدّي الواجهة العنوان ${m[1]} وقناع الشبكة ${m[2]}.`],
  [/^no shutdown/, () => 'بيشغّل البورت (البورتات في الروتر بتبقى مقفولة افتراضيًا).'],
  [/^clock rate /, () => 'سرعة الساعة على طرف الـ DCE في كابل السيريال.'],
  [/^ip routing/, () => 'بيخلي السويتش ال Layer 3 يعمل routing بين الشبكات.'],
  [/^ip route (\S+) (\S+) (\S+)/, (m) => m[1] === '0.0.0.0' ? `مسار افتراضي: أي حاجة مش معروفة تتبعت عن طريق ${m[3]}.` : `مسار ثابت: للشبكة ${m[1]} (قناع ${m[2]}) ابعت عن طريق ${m[3]}.`],
  [/^ip default-gateway (\S+)/, (m) => `بيحدد الجيتواي ${m[1]} للسويتش (عشان تدخل عليه من شبكات تانية).`],
  [/^ip dhcp excluded-address (\S+)(?: (\S+))?/, (m) => `بيستثني العناوين من ${m[1]}${m[2] ? ' إلى ' + m[2] : ''} من التوزيع التلقائي (محجوزة).`],
  [/^ip dhcp pool (\S+)/, (m) => `بيعمل مجموعة DHCP اسمها ${m[1]} توزّع عناوين تلقائي.`],
  [/^network (\S+) (\S+)/, (m) => `الشبكة اللي هتتوزع منها العناوين: ${m[1]} قناع ${m[2]}.`],
  [/^default-router (\S+)/, (m) => `الجيتواي اللي هيتبعت للأجهزة: ${m[1]}.`],
  [/^dns-server (\S+)/, (m) => `سيرفر الـ DNS اللي هيتبعت للأجهزة: ${m[1]}.`],
  [/^vlan (\d+)/, (m) => `بيعمل VLAN رقم ${m[1]}.`],
  [/^name (\S+)/, (m) => `بيسمّي الـ VLAN ${m[1]}.`],
  [/^switchport mode access/, () => 'البورت ده للأجهزة العادية (access) مش للربط بين سويتشات.'],
  [/^switchport access vlan (\d+)/, (m) => `بيحط البورت في VLAN ${m[1]}.`],
  [/^switchport mode trunk/, () => 'البورت ده بيشيل أكتر من VLAN (trunk) للربط بين الأجهزة.'],
  [/^no switchport/, () => 'بيحوّل البورت لبورت routing عادي (Layer 3).'],
  [/^spanning-tree portfast/, () => 'بيخلي البورت يشتغل بسرعة من غير ما ينتظر الـ spanning-tree.'],
  [/^ip nat inside source list (\d+) interface (\S+) overload/, (m) => `NAT: كل الأجهزة اللي في القائمة ${m[1]} تطلع بعنوان البورت ${m[2]}.`],
  [/^ip nat inside/, () => 'البورت ده ناحية الشبكة الداخلية (NAT inside).'],
  [/^ip nat outside/, () => 'البورت ده ناحية الإنترنت (NAT outside).'],
  [/^access-list (\d+) permit (\S+)/, (m) => `بيسمح للشبكة ${m[2]} في القائمة ${m[1]} (بتُستخدم مع NAT).`],
  [/^ip access-list extended (\S+)/, (m) => `بيعمل قائمة تحكم في الوصول (ACL) اسمها ${m[1]}.`],
  [/^permit ip any any/, () => 'بيسمح بأي حاجة تانية.'],
  [/^permit ip /, () => 'بيسمح بمرور الترافيك ده.'],
  [/^deny ip /, () => 'بيمنع الترافيك ده (عزل بين شبكتين).'],
  [/^ip access-group (\S+) in/, (m) => `بيطبّق القائمة ${m[1]} على الترافيك الداخل للبورت.`],
  [/^nameif (\S+)/, (m) => `اسم المنطقة على الـ ASA: ${m[1]}.`],
  [/^security-level (\d+)/, (m) => `مستوى الأمان ${m[1]} (الأعلى = أكثر ثقة).`],
  [/^same-security-traffic permit inter-interface/, () => 'بيسمح بمرور بين واجهات ليها نفس مستوى الأمان.'],
  [/^object network (\S+)/, (m) => `بيعرّف مجموعة شبكات اسمها ${m[1]} على الـ ASA.`],
  [/^subnet (\S+) (\S+)/, (m) => `الشبكة ${m[1]} قناع ${m[2]}.`],
  [/^nat \(/, () => 'ترجمة عناوين (NAT) على الـ ASA للشبكات الداخلية.'],
  [/^route (\S+) (\S+) (\S+) (\S+)/, (m) => `مسار ثابت على الـ ASA للشبكة ${m[2]} عن طريق ${m[4]}.`],
  [/^policy-map /, () => 'سياسة فحص الترافيك على الـ ASA.'],
  [/^class inspection_default/, () => 'بيطبّق الفحص الافتراضي.'],
  [/^inspect icmp/, () => 'بيسمح برد الـ ping على الـ ASA.'],
  [/^!/, () => 'سطر تعليق، الجهاز بيتجاهله.'],
];

export interface ArabicLine {
  text: string;
  known: boolean;
}

export const UNKNOWN_AR = 'لسه مفيش شرح';

export function explainAr(cmd: string): ArabicLine {
  const c = cmd.trim();
  if (!c) return { text: '', known: true };
  for (const [re, f] of RULES) {
    const m = re.exec(c);
    if (m) return { text: f(m), known: true };
  }
  return { text: UNKNOWN_AR, known: false };
}
