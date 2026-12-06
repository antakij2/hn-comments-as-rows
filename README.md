# Hacker News Comments as Rows
An extension for Firefox.

## What it does
How many times has this happened to you:
![A deeply nested comment on HN whose parent is not immediately visible](screenshots/without_extension.png)
What is this last comment replying to? You could hit the 'parent' button, but then you'd need to scroll down or use the 
'next' button, possibly a lot, to find your place at this comment again. I always found this kind of annoying.

But with this extension:
![That same comment, now with its parent immediately visible](screenshots/with_extension.png)
Now the parent comment is shown right above the child with a line connecting them, no matter how many other siblings
and their descendants come before the child.

### Navigation:
- Click and drag rows horizontally to scroll comments
- Single-click a comment to bring its children into view in the row below
- Double-click a comment to bring its parent into view in the row above
- Triple-click a comment to expand it, enabling highlighting and copying of its text

## TODO's
- This extension probably doesn't expose downvoting functionality. My karma on HN isn't high enough to let me downvote,
so I don't know how that works in the browser yet 🤪
- Add the traditional root, parent, prev, and next navigation buttons to each comment bubble

## Did Claude write most of this code?
Yes.
