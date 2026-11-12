package com.nokialauncher.dumbmode;

import java.net.URI;
import java.net.IDN;
import java.util.*;

/** Local package-to-host rules. Never matches page text, search queries or URL paths. */
public final class DumbModeWebPolicy {
 private static final Map<String,List<String>> DOMAINS = new HashMap<>(), BROWSERS = new HashMap<>();
 static {
  sites("com.google.android.youtube", "youtube.com","youtu.be","youtube-nocookie.com");
  sites("com.google.android.apps.youtube.kids", "youtubekids.com");
  sites("com.facebook.katana", "facebook.com","fb.watch","fb.com");
  sites("com.facebook.lite", "facebook.com","fb.watch","fb.com");
  sites("com.facebook.orca", "messenger.com","m.me");
  sites("org.telegram.messenger", "web.telegram.org","t.me","telegram.me");
  sites("com.whatsapp", "web.whatsapp.com","wa.me");
  sites("com.whatsapp.w4b", "web.whatsapp.com","wa.me");
  sites("com.google.android.gm", "mail.google.com");
  sites("org.lichess.mobileV2", "lichess.org");
  sites("org.lichess.mobile", "lichess.org");
  sites("com.instagram.android", "instagram.com");
  sites("com.instagram.barcelona", "threads.net","threads.com");
  sites("com.twitter.android", "twitter.com","x.com");
  sites("com.reddit.frontpage", "reddit.com","redd.it");
  sites("com.zhiliaoapp.musically", "tiktok.com");
  sites("com.zhiliaoapp.musically.go", "tiktok.com");
  sites("com.ss.android.ugc.trill", "tiktok.com");
  sites("com.discord", "discord.com","discord.gg");
  sites("tv.twitch.android.app", "twitch.tv");
  sites("com.pinterest", "pinterest.com","pin.it");
  sites("com.snapchat.android", "snapchat.com");
  for(String p:Arrays.asList("com.android.chrome","com.chrome.beta","com.chrome.dev","com.chrome.canary","com.brave.browser","com.brave.browser_beta","com.microsoft.emmx","com.microsoft.emmx.beta")) browser(p,"url_bar");
  browser("org.mozilla.firefox","mozac_browser_toolbar_url_view","mozac_browser_toolbar_edit_url_view","url_bar");
  browser("org.mozilla.fenix","mozac_browser_toolbar_url_view","mozac_browser_toolbar_edit_url_view","url_bar");
  browser("com.sec.android.app.sbrowser","location_bar_edit_text","location_bar_text");
  browser("com.opera.browser","url_field","url_bar");
  browser("com.opera.mini.native","url_field","url_bar");
  browser("com.heytap.browser","url_bar","url","search_input","search_text");
  browser("com.coloros.browser","url_bar","url","search_input","search_text");
  // Additional exact address-resource adapters adapted from MIT AppBlock.
  // Source commit/provenance: docs/third-party/AppBlock.md; license is bundled in assets/third-party.
  browser("com.vivaldi.browser","url_bar");
  browser("com.kiwibrowser.browser","url_bar");
  browser("org.mozilla.firefox_beta","mozac_browser_toolbar_url_view");
  browser("com.duckduckgo.mobile.android","omnibarTextInput");
 }
 private static void sites(String p,String... d){DOMAINS.put(p,Arrays.asList(d));}
 private static void browser(String p,String... ids){List<String> out=new ArrayList<>();for(String id:ids)out.add(p+":id/"+id);BROWSERS.put(p,Collections.unmodifiableList(out));}
 public static boolean isBrowser(String p){return BROWSERS.containsKey(p);}
 public static List<String> addressIds(String p){return BROWSERS.getOrDefault(p,Collections.emptyList());}
 public static boolean isAddressField(String p,String id){return addressIds(p).contains(id);}
 /** Distinguishes a real current-address observation from missing/title/search text. */
 public static boolean hasAddressHost(String raw){return parseAddressHost(raw)!=null;}
 public static Set<String> domainsFor(Set<String> packages){
  Set<String> out=new HashSet<>();for(String p:packages)out.addAll(DOMAINS.getOrDefault(p,Collections.emptyList()));return out;
 }
 public static String normalizeDomain(String raw){
  if(raw==null)return null;String d=raw.toLowerCase(Locale.ROOT);
  if(d.startsWith("*."))d=d.substring(2);while(d.endsWith("."))d=d.substring(0,d.length()-1);
  if(!d.contains(".")||d.contains("*")||d.contains("/")||d.contains(":"))return null;
  try{return IDN.toASCII(d,IDN.USE_STD3_ASCII_RULES);}catch(IllegalArgumentException bad){return null;}
 }
 public static boolean isBlocked(String raw,Set<String> blocked){return isBlockedByHosts(raw,domainsFor(blocked));}
 public static boolean isBlockedByHosts(String raw,Set<String> domains){
  if(domains.isEmpty())return false;
  String host=parseAddressHost(raw);if(host==null)return false;
  for(String domain:domains)if(domain!=null&&(host.equals(domain)||host.endsWith("."+domain)))return true;
  return false;
 }
 private static String parseAddressHost(String raw){
  if(raw==null||raw.length()>8192)return null;
  try {
   String value=raw.trim();if(value.isEmpty()||value.matches(".*\\s.*"))return null;
   URI uri=new URI(value.contains("://")?value:"https://"+value);
   if(!"http".equalsIgnoreCase(uri.getScheme())&&!"https".equalsIgnoreCase(uri.getScheme()))return null;
   return normalizeDomain(uri.getHost());
  }catch(Exception malformed){return null;}
 }
 private DumbModeWebPolicy(){}
}
