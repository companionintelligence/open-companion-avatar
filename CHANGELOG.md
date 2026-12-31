# Changelog

Notable changes to Companion Avatar, for the people who use it and the people who run it. The format loosely follows
[Keep a Changelog](https://keepachangelog.com/). A number in brackets is the pull request. The notes of
[0.3.0](https://github.com/companionintelligence/Companion-Avatar/releases/tag/v0.3.0),
[0.2.0](https://github.com/companionintelligence/Companion-Avatar/releases/tag/v0.2.0) and
[0.1.0](https://github.com/companionintelligence/Companion-Avatar/releases/tag/v0.1.0) are with those releases.

## 1.3.0 — unreleased

Rooms to walk around in, and people to meet there. On the web, on computers and on Android this follows 0.3.0. On iPhone
and iPad it follows 1.2 of December 21, 2026, which already had June's tour and the switch for sharing error codes. The
iPhone and iPad build that went to Apple on December 25, 2026 does not have what came with #312 and later.

### Added

- **People at home in their rooms.** June is on the night shift in Bay 07, Maya in her kitchen, Theo in his bicycle
  workshop, Iris in her observatory and Felix in his record shop. Each of them shows you round, with lines recorded in
  synthetic voices. (#290, #298, #300)
- **An avatar that does what you ask.** Tap the floor to send it there, or write or say “come closer”, “sit down” or “go
  to the stove, light it, then sit down”. It walks, sits, points and gestures with the whole body. On a phone or tablet
  you can also steer it with a thumbstick. (#300, #332)
- **A gallery** of the avatars, their moves, their voices, the scenes and things to say. (#300, #312)
- **More places to visit.** Four rooms of computer history, from the 1960s to the 1990s (#314). An old gate, a frozen
  lake, a star deck and a concert stage that put on a show (#327). Five interactive worlds with a story each (#318). A
  workshop drawn from many small points instead of surfaces (#313). Most scenes have plants and wildlife (#326, #330).
- **A live cast.** Two characters play a story with you, and your choices change what happens next. On opencompanion.org
  an AI model at Cloudflare writes what they say. The panel tells you what is sent there before you join. Your browser
  remembers what you chose until you press **Forget**. (#320, #337, #339, #341, #342, #343)
- **Neural portraits.** Jack, Jane, John and Sasha are drawn from such points too. **Two voices** lets two of them play
  a conversation, which you can save as a video. (#313, #315, #317)
- **Animals.** A Maine Coon, a Labrador Retriever and an alpaca, each with tricks. (#373)
- **Avatar Studio.** Make a guide of your own with a name, a role, a look and a voice, and share it as a file. (#373,
  #376)
- **Answers about the exhibits** in Bay 07 and the machine room, which work offline once the room has loaded. (#370)
- **Room visits.** Compare two dated scans of a room, from your Companion Memory or from a file, and ask what moved.
  (#349, #350, #353, #354, #358, #364, #365)
- **Walk**, a page of its own with a companion who follows you, waits for you and finds a way round obstacles. (#299)
- **In a headset**, a panel for hands and controllers, a high five and a handshake. In your own room the avatar keeps to
  the floor and the furniture that the headset reports. (#300)
- **It says what it is.** **Chat → About this session** says whether a script or an AI is answering, and that no person
  is. (#300, #304, #312)
- **Numbers to call** when somebody writes that they are in danger. The app answers such a message itself. It misses
  much of what people write in their own words, so do not rely on it. (#300, #304, #307)
- **Views** from the whole room to a close-up of the face. (#298)
- **Share error codes**, a switch in Settings that is off until you turn it on. Not every build has it. (#298)

### Changed

- The web page opens in the machine room. The apps open in June's room until you pick another character. (#298, #302)
- The room shows first, then the avatar, then the rest of its moves. (#302)
- opencompanion.org is the main address. avatar.ci.computer goes on working. (#305)
- With the controls closed, the microphone button is beside the message box. (#294)
- With a proxy, the voice starts as soon as the first sentence is complete. (#374)
- Entering VR or AR never turns on the microphone. An answer that is being spoken ends when you leave the tab or lock
  the phone. (#298)
- “Auto-submit” is now called **Send when you pause**, and nothing is sent by itself when it is off. (#300)
- Changing the account, or the Companion Memory that goes with it, clears the chat. (#351)
- The WebGPU switch is gone from Settings. It had no effect. (#303)
- The microphone is closed while nobody sees the page, for example during a call in another tab. It opens again with the
  page.
- Back on Android closes what is open. With nothing open, it leaves the app.
- The phone and desktop apps no longer carry the live cast's voices, which only the website plays.
- Windows names Companion Intelligence as the publisher.

### Fixed

- On an iPhone the voice could stay silent, from the start or after a phone call. (#300, #303)
- On an iPhone or iPad, June's tour could stall at the start and at the first tap. (#309)
- A tap on **Mic** could be lost while a scene was loading. (#301)
- The status line says **Speaking** until the last sentence, and **Listening** while the microphone is on. (#303)
- VR and AR began inside the avatar. Now it stands in front of you, also after **Recenter**. (#288)
- **Smaller** and **Larger** changed the size of the room as well as the avatar. (#300)
- The view could go through a wall, and skin could show through clothes. (#306, #308)
- June's mouth could move between two phrases. (#375)
- After the sign-in ran out, Settings could still show the old email address. (#366)
- **Replay** was missing after some answers of June's tour, such as the one about the green screen.
- An Ollama address without `http://`, such as `localhost:11434`, failed **Check connection**, which chat waits for.
- A copy of the app that you run on `localhost` started an emulated headset, whose button covered the page's own.
- In a headset, the view could stay black from the second visit to VR or AR on.
- **Take Photo or Video** and **Record** in Avatar Studio ended the iPhone app.
- The iPhone app could stay blank after iOS had stopped its page to free memory.
- The microphone said **Listening** where nothing could turn speech into text. Now it goes off, and the page says why.
- A reply that a device has no voice for stays on the picture to be read. The app says so once.
- The Android and macOS apps said that a file was saved when nothing was. Now they say what to do instead.
- **Room replay** did nothing in the phone and desktop apps.
- The sign-in ended when the connection dropped for a moment.
- When you empty an address in Settings, the app uses its usual server again. Before, the old address came back.
- When Ollama does not answer, the app names what to add to `OLLAMA_ORIGINS`, or says that it needs an https address.
- An Android phone with an old Android System WebView stayed on the start screen. Now the app says what to update.
- The Android app closed when you answered Android's first question about the microphone.
- With Android System WebView or Chrome 93 to 110, many panels had no background and were hard to read.
- Moving to a new Android phone no longer copies the app's settings.

### For servers

- A proxy that you start from the source now answers only the same computer. `APP_LISTEN_HOST=0.0.0.0` lets the network
  in. The container image sets that itself.
- The development servers answer only the same computer as well, unless you start them with `--host`.
- The web container takes two minutes of speech without a pause. Before, it refused more than about 16 seconds.
- Remove `APP_CI_SERVER_API_KEY` and `APP_AIAVATARKIT_TOKEN` from the proxy. One key for everybody no longer opens a
  Memory. (#349, #351)
- If the website is to call your proxy, `APP_ALLOWED_ORIGINS` needs `https://opencompanion.org` as well. (#305)
- Building from the source needs Node 26. (#363)

### Updating

- **Android:** 0.3.0 was signed with a temporary key, so Android does not install this version over it. Uninstall 0.3.0
  first. That deletes what it stored on the phone, such as your settings.

### Known limits

- Without a language model the replies are scripted. Settings connects one.
- The Android app cannot use the voices of the phone. Recorded lines are heard, and every other reply is text unless you
  connect a speech server.
- The Android and macOS apps cannot save files yet. A web browser can.
- VR and AR need a browser with WebXR, such as the one in a headset. The phone and desktop apps have none.
- Most of this was tested in browsers, simulators and an emulated headset, and little of it on real phones and headsets.
