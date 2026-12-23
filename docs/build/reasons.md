# Say why before you build

A screen can be beautiful and still be a bad idea. The plus of the iPhone app once asked “Photos or Files?”. It looked right and it worked. But a person with a song had to wonder where songs go, a next kind of file would have needed a next choice, and Tupa could see by itself what each file is. Four lines before the first line of code could have shown that.

## When

Write a reason when people get something new to do, or when the app starts to ask them something: a feature, a choice, a category, a step, a setting. Write none for a fix, for wording or for looks. When the owner has decided it, write down what was decided and what it costs, and go on.

## What

The reason goes under “Why it works this way” in the `APP.md` of the app. An older app gets that file with its first reason. Four lines, a sentence or two each:

```md
### Add something

- **Someone wants to** keep a ticket that lies in Files, or yesterday’s photos, without sorting them.
- **Ways:** (A) Ask what it is, then open the right place. Clear today, but one more choice for each kind. (B) Take anything and sort it afterwards. Nothing to choose, but it can sort wrongly.
- **Chosen:** B, because the file says what it is. A wrong guess can be changed. iPhone keeps photos and files in two places, so there the plus asks where to look, never what it is.
- **Ten times more:** songs, films and scans come in the same way. The plus stays as it is.
```

Five questions find most of the weak ideas:

1. Does the app ask for something that it could find out, guess or leave out? Then it should not ask.
2. Do the choices answer one question, and does everything a person may bring fit exactly one of them?
3. Is one of the ways to add nothing at all, or to let an existing part do it? Without a real second way it is a description, not a reason.
4. When someone changes their mind, does one press move, lose or lock more than they meant? Can they take it back?
5. Does it still hold with ten times as many kinds, entries or people, and on every platform?

If the lines do not come easily, the idea is not ready. Change the idea, not the lines.

## Let someone doubt it

The [critic](../testing/critic.md) looks at pictures and cannot see that an idea is wrong. So before the first screen of a new app, and before a feature that is hard to take back, a fresh agent questions the ideas. It gets `APP.md`, or for an app that exists the running app, its texts and its flows. Give it these words, with the paths filled in.

> You question the ideas of a product, not its looks. Ignore color, spacing, wording and bugs. Read <files>. Do not look for the reasons of the people who built it until you have your findings.
>
> First list what a person can do here, and every place where the app asks them to choose, name, sort, confirm or set something. Then go through that list as three people: one who opens the app for the first time, one who has used it for a year and has a lot in it, and one who brings something nobody planned for.
>
> For each place ask: Could the app know this itself? Do the choices answer one question, and where does the thing go that fits none or two of them? What happens with ten times more? Does one press change, lose or lock more than the person meant, and can they take it back? Is everything that the app says or promises here true? Do two parts do the same job? Does it work the same way elsewhere in this product? What would be lost if it were not there?
>
> Write at most seven findings, the worst first. For each: the place, one concrete situation in which a person gets stuck or wonders “why is it like this?”, the best reason you can think of for the way it is, a better way, and what the better way costs. Leave out what you cannot show with a situation, and what is only a matter of taste. Say how sure you are. Fewer findings are better than weak ones.

Whoever builds the app checks each finding in the code first, because an agent can misread it, and answers it: change it, or keep it with the reason in `APP.md`. One round is enough. A change of what the product is goes to the owner, with both ways and a recommendation.
