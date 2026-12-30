/* ================== admin-tour-copy.js ==================
   ALL the words of the admin guided tour (scripts/admin-tour.js).
   Edit wording here freely; keep the keys (the names before the colons)
   as they are. Plain text only: no HTML. Keep each step to one idea.

   Chapters and steps run in the order written here. The engine in
   admin-tour.js knows what each step key points at and waits for.
   ========================================================== */
window.TB_TOUR_COPY = {
  helperName: "Sprinkle",

  ui: {
    helpButton: "Help",
    helpButtonLabel: "Help and tour",
    menuTitle: "Help & tour",
    menuIntro: "Little hands-on lessons. It's all practice, so nothing you do in a lesson is saved.",
    menuDone: "Done",
    menuReset: "Clear my ticks",
    menuResetDone: "Ticks cleared. Every lesson is fresh again.",
    minutes: (n) => `about ${n} min`,
    finishedLabel: "finished",
    next: "Next",
    back: "Back",
    skip: "Skip",
    finish: "Finish",
    showMe: "Show me",
    stepOf: (n, total) => `Step ${n} of ${total}`,
    practiceBadge: "Practice mode: nothing is saved",
    exitPractice: "Exit practice",
    practiceSaved: "Practice: nothing was saved 🧁",
    unsavedTitle: "One moment!",
    unsaved: "You have something unsaved, finish or save it first.",
    busyTitle: "Still working…",
    busy: "Something is still saving. Give it a moment, then try again.",
    okay: "Okay",
    trippedTitle: "Oops!",
    tripped: "I tripped over my own wrapper. The lesson has stopped and nothing was saved.",
    done: "Done",
    nextLesson: "Next lesson",
    chapterDoneTitle: "Hooray!",
    unavailable: "This lesson can't run right now. Please try again later.",
    offerTitle: "Hello! I'm Sprinkle",
    offerText: "Want a quick tour of the basics? About 2 minutes.",
    offerYes: "Yes please!",
    offerLater: "Maybe later",
    offerLaterNote: "No wahala. The Help button up top has all the lessons whenever you want them.",
  },

  chapters: {
    basics: {
      title: "Getting around",
      blurb: "The tabs, your shop link, logging out and staying safe.",
      celebrate: "Yay! You know your way around now.",
      steps: {
        hello: {
          title: "Hi there!",
          text: "I'm Sprinkle, your bakery helper. Let's take a short walk around your shop's back office.",
        },
        tabs: {
          title: "Your rooms",
          text: "These buttons are like rooms in your shop. Tap any one to peek inside.",
          hint: "Tap any of the buttons in the bar, like Stats.",
        },
        site: {
          title: "See your shop",
          text: "Site opens your shop the way customers see it, in a new tab.",
        },
        sync: {
          title: "All caught up?",
          text: "This little badge shows if your changes have reached the shop. Green means all good.",
        },
        logout: {
          title: "Logging out",
          text: "When you're done, tap Logout. Always do it on a shared phone or computer.",
        },
        autologout: {
          title: "I'll keep watch",
          text: "If the panel sits untouched for 15 minutes, you're logged out to keep the shop safe. A minute before, \"Still there?\" pops up. Tap it to stay.",
        },
        password: {
          title: "Your password",
          text: "To change your password, open Settings. Pick one only you know.",
        },
        share: {
          title: "Keep it yours",
          text: "Never share your login, not even with helpers. If someone needs access, add them as their own admin in Settings.",
        },
      },
    },

    product: {
      title: "Add a product",
      blurb: "Name, price, category and a photo.",
      celebrate: "Look at you! Your first practice cake is done.",
      steps: {
        open: {
          title: "A new treat",
          text: "Tap Add New Product to start.",
          hint: "It's the button just here.",
        },
        name: {
          title: "Give it a name",
          text: "Type the name customers will see, like Chocolate Fudge Cake.",
          hint: "Tap the box and type any name.",
          sample: "Chocolate Fudge Cake",
        },
        price: {
          title: "Set the price",
          text: "Type the price in naira, just the number. 12500 shows as ₦12,500.",
          hint: "Numbers only, no ₦ sign or commas.",
          sample: "12500",
        },
        oldprice: {
          title: "Running a promo?",
          text: "Selling it cheaper for a while? Put the old price here and customers see a discount. If not, leave it empty.",
          sample: "15000",
        },
        category: {
          title: "Where it lives",
          text: "Pick a category, so customers find it in the right place on the shop.",
          hint: "Tick any one of the boxes.",
        },
        photo: {
          title: "Say cheese!",
          text: "A photo makes it yummy. For practice, tap Show me and I'll use one of ours.",
          hint: "Tap Show me for a sample photo.",
        },
        options: {
          title: "Flavours and sizes",
          text: "Flavours, sizes and colours go here. They get their own little lesson.",
        },
        save: {
          title: "Save it",
          text: "Tap Save. In practice nothing is saved, so go ahead!",
          hint: "The Save button is at the bottom of the form.",
        },
        list: {
          title: "Your shelf",
          text: "For real, your cake would now sit in this list. Tap Edit on any product to change it later.",
        },
      },
    },

    categories: {
      title: "Categories & the shop menu",
      blurb: "Group your products and pick what the top menu shows.",
      celebrate: "Beautiful! Your shop is nicely organised.",
      steps: {
        tab: {
          title: "Categories",
          text: "Tap Categories.",
          hint: "It's in the bar of buttons.",
        },
        name: {
          title: "A new group",
          text: "Type a name for a new category, like Birthday cakes. The link name fills itself.",
          hint: "Tap the box and type any name.",
          sample: "Birthday cakes",
        },
        add: {
          title: "Add it",
          text: "Tap Add. It's only practice, so nothing changes on your shop.",
          hint: "The Add button is right beside the boxes.",
        },
        list: {
          title: "Your categories",
          text: "This is the order they show on the shop. Use the arrows to move one, and Open to rename it or choose its products.",
        },
        menutab: {
          title: "The top menu",
          text: "Now tap Menu.",
          hint: "It's in the bar of buttons.",
        },
        menulist: {
          title: "What customers see",
          text: "This is the menu at the top of your shop. Show, hide or move each item.",
        },
        menusave: {
          title: "Save the menu",
          text: "When you're happy, tap Save. Try it now, it's practice.",
          hint: "Tap the Save button.",
        },
      },
    },

    options: {
      title: "Flavours, sizes & colours",
      blurb: "Give a product choices, with extra prices.",
      celebrate: "Sweet! Customers can now pick their favourite.",
      steps: {
        tab: {
          title: "Saved sets",
          text: "Tap Options.",
          hint: "It's in the bar of buttons.",
        },
        sets: {
          title: "Make once, use often",
          text: "Saved sets are lists you reuse, like Cake sizes. Make one here and add it to many products.",
        },
        toggle: {
          title: "Add a flavour",
          text: "Here's a practice product. Tap Flavour to give it flavours.",
          hint: "Tap the Flavour button.",
        },
        choice: {
          title: "Name a flavour",
          text: "Type a flavour, like Chocolate.",
          hint: "Tap the first box and type.",
          sample: "Chocolate",
        },
        price: {
          title: "Costs more?",
          text: "If this flavour costs extra, put the extra here, like 500. Same price? Leave it empty.",
          sample: "500",
        },
        source: {
          title: "Or use a saved set",
          text: "Instead of typing, you can pick a saved set here and its choices come in.",
        },
        save: {
          title: "Save it",
          text: "Tap Save. Practice only, nothing changes.",
          hint: "The Save button is at the bottom of the form.",
        },
      },
    },

    home: {
      title: "Home page: slides, sections, announcement",
      blurb: "The big pictures, the rows and the top banner.",
      celebrate: "Gorgeous! Your front window is all set.",
      steps: {
        tab: {
          title: "The big pictures",
          text: "Tap Hero Carousel. These are the large slides at the top of your home page.",
          hint: "It's in the bar of buttons.",
        },
        add: {
          title: "A new slide",
          text: "Tap Add Carousel Image.",
          hint: "It's the button just here.",
        },
        fields: {
          title: "Short and sweet",
          text: "Each slide has a photo, a big title, a short line and a button. Keep the title short.",
        },
        hometab: {
          title: "The rows",
          text: "Now tap Home page.",
          hint: "It's in the bar of buttons.",
        },
        sections: {
          title: "Your home page rows",
          text: "These are the rows on your home page. Hide one, rename it or move it. Then tap Save.",
        },
        contenttab: {
          title: "The announcement",
          text: "Now tap Content.",
          hint: "It's in the bar of buttons.",
        },
        flash: {
          title: "Switch it on",
          text: "Choose Shown to put a one-line message above your shop.",
          hint: "Pick Shown from the list.",
        },
        flashtext: {
          title: "Your message",
          text: "Type a short message, like Free delivery this weekend!",
          hint: "Tap the box and type.",
          sample: "Free delivery this weekend!",
        },
        prefooter: {
          title: "The bottom of your shop",
          text: "The Pre-footer box sets the How ordering works part above your footer: the steps, your notice days, delivery area and Instagram link.",
        },
        save: {
          title: "Save it",
          text: "Tap Save. Practice only, so your shop stays as it is.",
          hint: "Tap the Save button.",
        },
      },
    },

    orders: {
      title: "Orders and tracking",
      blurb: "Requests from the website, paid orders and fully booked days.",
      celebrate: "Lovely! Every order has a home now.",
      steps: {
        tab: {
          title: "Your orders",
          text: "Tap Orders.",
          hint: "It's in the bar of buttons. The number shows new requests.",
        },
        views: {
          title: "Four little drawers",
          text: "Requests come from the website's order form. Orders are the paid ones you're making. What's due shows today, tomorrow and this week.",
        },
        request: {
          title: "A request",
          text: "Each one has a code like R-4K7P, the same as in their WhatsApp message. Once they've paid, open it, add the final price and tap Paid. I'll have a WhatsApp message ready with their tracking link.",
        },
        myOrders: {
          title: "Their side",
          text: "Customers now see My orders on the website. Once you tap Paid, their request turns into the order with its tracking link by itself.",
        },
        calendar: {
          title: "Fully booked?",
          text: "Tap Calendar.",
          hint: "It's the last of the small buttons.",
        },
        booked: {
          title: "Close a day",
          text: "Tap a day to mark it fully booked: the order form won't accept it. In a lesson nothing is saved, so try it!",
        },
      },
    },

    reviews: {
      title: "Customer reviews",
      blurb: "Approve reviews and add ones customers sent you.",
      celebrate: "Sweet! Kind words, ready to shine.",
      steps: {
        tab: {
          title: "Kind words",
          text: "Tap Reviews.",
          hint: "It's in the bar of buttons.",
        },
        waiting: {
          title: "Waiting for you",
          text: "Reviews from customers' tracking pages wait here. Read them, then tap Approve to put them on the website.",
        },
        add: {
          title: "Got one on WhatsApp?",
          text: "Tap Add a review to paste words a customer sent you.",
          hint: "The button is just above the lists.",
        },
        consent: {
          title: "Ask first",
          text: "Only tick this once they've said yes. First name and area only, never a surname or phone number.",
        },
        preview: {
          title: "Just like the website",
          text: "This is how the card will look. In a lesson nothing is saved, so play as much as you like.",
        },
      },
    },

    stats: {
      title: "Reading your stats",
      blurb: "Visitors, orders and your photo space.",
      celebrate: "Brilliant! You can read your numbers like a pro.",
      steps: {
        tab: {
          title: "Your numbers",
          text: "Tap Stats.",
          hint: "It's in the bar of buttons.",
        },
        range: {
          title: "Pick a time",
          text: "Choose how far back to look, like 7 days.",
          hint: "Pick another option from the list.",
        },
        totals: {
          title: "The big picture",
          text: "Visitors, orders sent and their value. Orders are counted when someone sends one on WhatsApp.",
        },
        storage: {
          title: "Photo space",
          text: "This shows how much photo space you've used. If it gets full, delete old photos you no longer need.",
        },
      },
    },
  },
};
