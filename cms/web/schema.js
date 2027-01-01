// Every field the CMS keeps. Forms, checks, the Fields page and the app's catalog are all made from this one list.
// Types: text, long, number, yes, date, link, words (many short texts), scripts (one text per language),
//        pick (fixed choices), list:x (one choice from Lists), lists:x (many choices from Lists)
// app: 1 means the phone app receives it. Fields without it are for the team only.
const f = (key, label, type, o = {}) => ({ key, label, type, ...o });

export const SCHEMA = {
  name: [
    { title: 'Name', fields: [
      f('name', 'Name in English', 'text', { req: 1, app: 1 }),
      f('scripts', 'Name in other scripts', 'scripts', { app: 1, help: 'Telugu is needed before a name can go live. New languages come from Lists.' }),
      f('spellings', 'Other spellings people type', 'words', { app: 1, help: 'Laxmi, Lachmi. Search finds the name by any of these. One spelling can belong to one name only.' }),
      f('say', 'How to say it', 'text', { help: 'For whoever makes the song, such as su-MANTH.' }),
      f('type', 'What it is', 'list:types', { app: 1, help: 'First name today. Relations such as Amma or Nanna later.' }),
      f('gender', 'Female or male', 'pick', { app: 1, options: [['female', 'Female'], ['male', 'Male'], ['any', 'Both']] })] },
    { title: 'Where it shows', fields: [
      f('status', 'Status', 'pick', { req: 1, options: [['draft', 'Draft'], ['live', 'Live'], ['hidden', 'Hidden']] }),
      f('featured', 'Show on the home screen', 'yes', { app: 1 }),
      f('rank', 'Popularity', 'number', { app: 1, help: '1 is the most popular. Smaller numbers show first.' }),
      f('groups', 'Groups', 'lists:groups', { app: 1 }),
      f('regions', 'Regions', 'lists:regions', { app: 1 })] },
    { title: 'For the team', fields: [
      f('source', 'Came from', 'pick', { options: [['starter', 'First 1,500'], ['request', 'User request'], ['manual', 'Added by the team']] }),
      f('notes', 'Notes', 'long')] }],

  song: [
    { title: 'Song', fields: [
      f('version', 'Version', 'text', { req: 1, app: 1, help: 'A, B, C.' }),
      f('main', 'Plays first', 'yes', { app: 1 }),
      f('use', 'Used as', 'list:uses', { req: 1, app: 1, help: 'Ringtone today. Alarm when you add name alarms.' }),
      f('lang', 'Song language', 'list:langs', { req: 1, app: 1 }),
      f('style', 'Style', 'list:styles', { app: 1 }),
      f('voice', 'Singer', 'pick', { app: 1, options: [['female', 'Female'], ['male', 'Male'], ['duet', 'Duet'], ['child', 'Child']] }),
      f('address', 'Name is sung as', 'list:address', { app: 1, help: 'Lakshmi garu today. Anna, Akka or the name alone later.' }),
      f('occasion', 'Occasion', 'list:occasions', { app: 1 }),
      f('energy', 'Energy', 'pick', { app: 1, options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['very high', 'Very high']] }),
      f('title', 'Title in the app', 'text', { app: 1, help: 'Empty means “Version A”.' }),
      f('theme', 'Theme', 'text', { help: 'What the song is about, such as a call from home.' }), f('lyrics', 'Lyrics', 'long', {}), f('lyrics_roman', 'Lyrics in English letters', 'long', {})] },
    { title: 'Who gets it', fields: [
      f('status', 'Status', 'pick', { req: 1, options: [['draft', 'Draft'], ['check', 'Needs a check'], ['live', 'Live'], ['hidden', 'Hidden'], ['rejected', 'Rejected']] }),
      f('access', 'Free or paid', 'pick', { app: 1, options: [['free', 'Free'], ['paid', 'Paid']] }),
      f('product', 'Play Store product ID', 'text', { app: 1, help: 'Only for paid songs.' }),
      f('from', 'Show from', 'date', { app: 1, help: 'For festival songs. Empty means always.' }), f('until', 'Show until', 'date', { app: 1 })] },
    { title: 'Listening check', fields: [
      f('name_ok', 'Name sung correctly', 'pick', { options: [['no_check', 'Not checked'], ['yes', 'Yes'], ['no', 'No']] }),
      f('check_note', 'What is wrong', 'text'), f('checked_by', 'Checked by', 'text', { auto: 1 }), f('checked_at', 'Checked on', 'date', { auto: 1 })] },
    { title: 'How it was made, and rights', fields: [
      f('maker', 'Made with', 'list:makers'), f('maker_model', 'Model', 'text'), f('maker_account', 'Account', 'text'), f('maker_link', 'Song link', 'link'), f('prompt', 'Style prompt', 'long'), f('made_at', 'Made on', 'date'),
      f('rights', 'Commercial rights', 'pick', { options: [['open', 'Not confirmed'], ['ok', 'Confirmed'], ['no', 'Not allowed']] }), f('rights_note', 'Proof of rights', 'text', { help: 'Plan, invoice or email that allows use in the app.' }), f('credit', 'Credit', 'text', { app: 1 }),
      f('file_name', 'File name', 'text', { help: 'Bulk upload finds the song by this.' }), f('notes', 'Notes', 'long')] }],

  request: [
    { title: 'Request', fields: [
      f('name', 'Name asked for', 'text', { req: 1 }), f('script', 'Name in Telugu', 'text'), f('gender', 'Female or male', 'pick', { options: [['female', 'Female'], ['male', 'Male'], ['any', 'Not given']] }), f('say', 'How to say it', 'text'),
      f('use', 'Used as', 'list:uses'), f('lang', 'Song language', 'list:langs'),
      f('status', 'Status', 'pick', { req: 1, options: [['waiting', 'Waiting'], ['making', 'Being made'], ['checking', 'Being checked'], ['ready', 'Ready'], ['closed', 'Closed']] }),
      f('due_at', 'Due by', 'time', { auto: 1 }), f('close_reason', 'Why it was closed', 'text', { help: 'The user sees this.' }), f('owner', 'Who is on it', 'text'), f('notes', 'Notes', 'long')] }],
};

// A song can hold several files, so a new phone or format never needs a new field.
export const FILES = [['play', 'Song for Android', 'mp3', 'audio/mpeg'], ['iphone', 'Song for iPhone', 'm4r', 'audio/mp4'], ['master', 'Original, best quality', 'wav', 'audio/wav'], ['cover', 'Picture', 'jpg', 'image/jpeg']];

export const LISTS = {
  langs: ['Languages', [['te', 'Telugu', 'తెలుగు']]],
  uses: ['Used as', [['ringtone', 'Ringtone', 'రింగ్‌టోన్'], ['alarm', 'Alarm', 'అలారం']]],
  styles: ['Styles', [['folk', 'Folk', 'జానపదం'], ['dance', 'Dance (teenmaar)', 'తీన్మార్']]],
  occasions: ['Occasions', [['everyday', 'Everyday', ''], ['birthday', 'Birthday', 'పుట్టినరోజు']]],
  address: ['Name is sung as', [['garu', 'Name + garu', 'గారూ'], ['plain', 'Name only', '']]],
  types: ['What a name is', [['first', 'First name', ''], ['full', 'Full name', ''], ['pet', 'Pet name', ''], ['relation', 'Relation', '']]],
  groups: ['Groups', [['top500', 'Top 500', ''], ['towns', 'Tier 2 & 3 towns', ''], ['christian', 'Christian', ''], ['muslim', 'Muslim', '']]],
  regions: ['Regions', [['ts', 'Telangana', 'తెలంగాణ'], ['ap', 'Andhra Pradesh', 'ఆంధ్రప్రదేశ్'], ['coastal', 'Coastal Andhra', ''], ['north', 'North Andhra', ''], ['rayala', 'Rayalaseema', '']]],
  makers: ['Made with', [['suno', 'Suno', ''], ['studio', 'Studio recording', '']]],
};

export const APP = [
  ['ask_on', 'Let users ask for missing names', 'yes', true], ['promise_hours', 'Hours promised for a missing name', 'number', 24], ['max_open', 'Open requests per user', 'number', 3],
  ['home_count', 'Popular names on the home screen', 'number', 10], ['min_version', 'Oldest app version that may run', 'text', '0.1'], ['update_text', 'Message to update the app', 'text', ''], ['notice', 'Notice on the home screen', 'text', ''], ['support_email', 'Support email', 'text', ''],
];
export const MESSAGES = [
  ['first', '1 hour after sign-in, no song played', 'మీ పేరు పాటలా వింటే ఎలా ఉంటుంది?', 'What does your name sound like as a song?'],
  ['day1', 'Day 1, listened but not set', '{N} గారూ, మీ పాట మీ కోసం ఎదురుచూస్తోంది', '{N} garu, your song is waiting for you'],
  ['day3', 'Day 3, still not set', 'రింగ్ అవగానే అందరికీ తెలియాలి, అది మీ ఫోన్ అని!', 'When it rings, everyone should know it is yours!'],
  ['ready', 'The requested song is live', '{N} గారూ, మీ రింగ్‌టోన్ వచ్చేసింది! ఇప్పుడే వినండి', '{N} garu, your ringtone is here! Listen now'],
  ['late', 'The promised time passed', '{N} గారూ, మీ పేరు సరిగ్గా పాడాలని చూస్తున్నాం, ఇంకొంచెం సమయం కావాలి', '{N} garu, we want to sing your name right and need a little more time'],
];
