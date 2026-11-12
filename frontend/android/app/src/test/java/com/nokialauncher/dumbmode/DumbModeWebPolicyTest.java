package com.nokialauncher.dumbmode;
import org.junit.Test;
import java.util.*;
import static org.junit.Assert.*;
public class DumbModeWebPolicyTest {
 @Test public void selectedAppBlocksMobileAndShortLinksButNotOtherSites(){
  Set<String> apps=Collections.singleton("com.google.android.youtube");
  assertTrue(DumbModeWebPolicy.isBlocked("https://m.youtube.com/watch?v=1",apps));
  assertTrue(DumbModeWebPolicy.isBlocked("youtu.be/123",apps));
  assertTrue(DumbModeWebPolicy.isBlocked("https://WWW.YOUTUBE.COM./shorts/1",apps));
  assertFalse(DumbModeWebPolicy.isBlocked("https://m.facebook.com",apps));
  assertFalse(DumbModeWebPolicy.isBlocked("https://youtube.com",Collections.emptySet()));
 }
 @Test public void hostnameBoundariesAndUserinfoCannotSpoofDomains(){
  Set<String> apps=Collections.singleton("com.google.android.youtube");
  for(String value:Arrays.asList("https://youtube.com.evil.example","https://notyoutube.com","https://youtube.com@evil.example","https://example.com/?url=https://youtube.com","javascript:youtube.com","this is youtube.com","https://example.com/youtube.com")) assertFalse(value,DumbModeWebPolicy.isBlocked(value,apps));
  assertTrue(DumbModeWebPolicy.isBlocked("https://other@youtube.com",apps));
 }
 @Test public void threadsIsSeparateFromInstagramAndHasBothDomains(){
  Set<String> apps=Collections.singleton("com.instagram.barcelona");
  assertTrue(DumbModeWebPolicy.isBlocked("https://www.threads.net/@a",apps));
  assertTrue(DumbModeWebPolicy.isBlocked("https://threads.com",apps));
  assertFalse(DumbModeWebPolicy.isBlocked("https://instagram.com",apps));
 }
 @Test public void facebookLiteHasSameWebsitesAndMessengerIsIndependent(){
  Set<String> apps=Collections.singleton("com.facebook.lite");
  assertTrue(DumbModeWebPolicy.isBlocked("https://m.facebook.com",apps));
  assertTrue(DumbModeWebPolicy.isBlocked("https://fb.watch/abcd",apps));
  assertFalse(DumbModeWebPolicy.isBlocked("https://messenger.com",apps));
 }
 @Test public void onlyKnownBrowserAddressNodesCanTriggerWebBlocking(){
  assertTrue(DumbModeWebPolicy.isBrowser("com.android.chrome"));
  assertTrue(DumbModeWebPolicy.isAddressField("com.android.chrome","com.android.chrome:id/url_bar"));
  assertFalse(DumbModeWebPolicy.isAddressField("com.android.chrome","com.android.chrome:id/page_text"));
  assertFalse(DumbModeWebPolicy.isAddressField("com.example.chat","com.android.chrome:id/url_bar"));
 }
 @Test public void mitBrowserAdaptersRecognizeOnlyTheirExactAddressResources(){
  String[][] adapters={
   {"com.vivaldi.browser","url_bar"},
   {"com.kiwibrowser.browser","url_bar"},
   {"org.mozilla.firefox_beta","mozac_browser_toolbar_url_view"},
   {"com.duckduckgo.mobile.android","omnibarTextInput"}
  };
  for(String[] adapter:adapters){
   String pkg=adapter[0];
   assertTrue(pkg,DumbModeWebPolicy.isBrowser(pkg));
   assertTrue(pkg,DumbModeWebPolicy.isAddressField(pkg,pkg+":id/"+adapter[1]));
   assertFalse(pkg,DumbModeWebPolicy.isAddressField(pkg,pkg+":id/page_text"));
   assertFalse(pkg,DumbModeWebPolicy.isAddressField(pkg,"com.android.chrome:id/"+adapter[1]));
  }
  assertFalse(DumbModeWebPolicy.isBrowser("com.example.unlisted.browser"));
 }
 @Test public void verifiedAppLinkHostsUseTheSameBoundaryChecks(){
  Set<String> hosts=new HashSet<>(Arrays.asList(DumbModeWebPolicy.normalizeDomain("*.App.Example.com.")));
  assertTrue(DumbModeWebPolicy.isBlockedByHosts("https://m.app.example.com/a",hosts));
  assertFalse(DumbModeWebPolicy.isBlockedByHosts("https://app.example.com.evil.test",hosts));
  assertNull(DumbModeWebPolicy.normalizeDomain("*"));
  assertNull(DumbModeWebPolicy.normalizeDomain("https://example.com/path"));
  assertNull(DumbModeWebPolicy.normalizeDomain("com"));
 }
 @Test public void knownAddressObservationAcceptsAllowedHostsWithoutABlockedDomainMatch(){
  for(String value:Arrays.asList("https://example.com/path?q=one","http://m.example.com","example.com/path","  example.com  ","HTTPS://EXAMPLE.COM/path")){
   assertTrue(value,DumbModeWebPolicy.hasAddressHost(value));
   assertFalse(value,DumbModeWebPolicy.isBlocked(value,Collections.singleton("com.google.android.youtube")));
  }
 }
 @Test public void missingTitleSearchAndMalformedTextAreUnknownInsteadOfAllowedAddresses(){
  assertFalse(DumbModeWebPolicy.hasAddressHost(null));
  for(String value:Arrays.asList("","  ","YouTube","New tab","search youtube.com","/path","https://","https://exa mple.com","javascript:example.com","ftp://example.com","https://example.com:bad")){
   assertFalse(value,DumbModeWebPolicy.hasAddressHost(value));
  }
  char[] oversized=new char[8193];Arrays.fill(oversized,'a');
  assertFalse(DumbModeWebPolicy.hasAddressHost(new String(oversized)));
 }
}
