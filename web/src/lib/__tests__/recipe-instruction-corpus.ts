// Title | ordered ingredient lines | steps. @N marks the exact insertion point
// and one-based ingredient occurrence. Unmarked mentions must remain untouched.
export const instructionCorpus = `
Harissa bowls|1 lb chicken thighs;2 tbsp harissa;1 tbsp honey;1 tsp cumin;1 cup rice|Mix @2harissa, @3honey and @4cumin. Coat @1chicken and serve over @5rice.
Fajitas|1 lb chicken breast;2 bell peppers;1 red onion;2 tbsp olive oil;1 tsp smoked paprika|Heat @4oil. Sear @1chicken, @2bell peppers and @3onion with @5paprika.
Tahini bowl|1 cup quinoa;2 tbsp tahini;1 tbsp lemon juice;1 cucumber;1 cup chickpeas|Whisk @2tahini with @3lemon juice. Top @1quinoa with @5chickpeas and @4diced cucumber.
Salmon bowl|2 salmon fillets;1 tbsp sesame oil;2 tbsp soy sauce;1 tsp ginger;1 cup brown rice|Brush @1salmon fillets with @3soy sauce, @4ginger and @2sesame oil. Serve with @5brown rice.
Burrito bowl|2 cups black beans;1 cup corn;1 avocado;1 lime;2 cups rice|Warm @1black beans and @2corn. Mash @3avocado with @4lime and spoon over @5rice.
Tofu bowl|300 g tofu;1 cup rice;1 tbsp sesame seeds;1 tbsp sesame oil;2 carrots|Brown @1tofu in @4oil. Layer @5carrots on @2rice and finish with @3sesame seeds.
Falafel salad|2 cups arugula;4 falafel;1 tomato;2 tbsp hummus;1 tbsp olive oil|Arrange @1arugula and @3sliced tomato. Top with @2falafel, @4hummus and @5olive oil.
Poke|200 g tuna;1 cup rice;1 tbsp soy sauce;1 avocado;1 tsp sesame seeds|Toss @1tuna with @3soy sauce. Assemble @2rice, @4avocado and tuna. Scatter @5sesame seeds.
Pesto pasta|8 oz spaghetti;1 cup basil;2 cloves garlic;2 tbsp olive oil;1 oz parmesan cheese|Blend @2basil, @3garlic, @4oil and @5grated parmesan. Toss with @1spaghetti.
Lemon orzo|1 cup orzo;2 tbsp butter;1 tsp lemon zest;1 tbsp lemon juice;1 cup spinach|Boil @1orzo for 8 minutes. Melt @2butter, add @3lemon zest and @4lemon juice. Fold in @5spinach.
Carbonara|1 lb spaghetti;3 eggs;100 g pancetta;1 cup pecorino;1 tsp black pepper|Beat @2eggs with @4pecorino and @5pepper. Crisp @3pancetta. Toss with @1spaghetti.
Tomato penne|12 oz penne;2 cups tomatoes;3 cloves garlic;1 tbsp olive oil;1 tsp dried oregano|Soften @3minced garlic in @4olive oil. Add @2tomatoes and @5oregano. Stir in @1penne.
Alfredo|8 oz fettuccine;1 cup heavy cream;2 tbsp butter;1 cup parmesan;1 tsp nutmeg|Melt @3butter. Whisk in @2heavy cream, @4parmesan and @5nutmeg. Add @1cooked fettuccine.
Lasagna|8 lasagna sheets;2 cups ricotta;1 egg;3 cups marinara;1 cup mozzarella|Combine @2ricotta and @3egg. Layer @1lasagna sheets with @4marinara and @5mozzarella.
Baked ziti|1 lb ziti;2 cups marinara;1 cup mozzarella;1 cup ricotta;2 tbsp basil|Toss @1ziti with @2marinara and @4ricotta. Cover with @3mozzarella and @5basil. Bake at 375°F.
Macaroni|2 cups macaroni;2 cups milk;2 tbsp flour;2 tbsp butter;1 cup cheddar|Cook @1macaroni. Whisk @3flour into @4melted butter. Pour in @2milk and @5cheddar.
Brownies|1 cup sugar;2 eggs;1 cup flour;4 oz chocolate;1 tsp vanilla extract|Melt @4chocolate. Beat @2eggs with @1sugar and @5vanilla extract. Fold in @3flour.
Banana bread|3 bananas;2 cups flour;1 tsp baking soda;1 egg;1 cup sugar|Mash @1bananas with @4egg and @5sugar. Sift in @2flour and @3baking soda.
Oat cookies|2 cups oats;1 cup brown sugar;1 cup flour;1 egg;1 tsp cinnamon|Combine @2brown sugar and @4egg. Add @1oats, @3flour and @5cinnamon. Bake 12 minutes.
Biscuits|2 cups all purpose flour;1 tbsp baking powder;1 tsp salt;6 tbsp butter;1 cup buttermilk|Sift @1flour, @2baking powder and @3salt. Cut in @4butter. Add @5buttermilk.
Apple muffins|2 apples;1 tsp cinnamon;2 cups flour;2 eggs;1 cup milk|Toss @1diced apples in @2cinnamon. Stir @4eggs and @5milk into @3flour.
Chocolate cake|200 g flour;50 g cocoa;150 g sugar;3 eggs;100 ml milk|Combine @1flour with @2cocoa and @3sugar. Beat in @4eggs and @5milk.
Scones|250 g flour;50 g sugar;100 g butter;1 cup blueberries;1 cup cream|Rub @3butter into @1flour. Fold in @2sugar and @4blueberries. Moisten with @5cream.
Cornbread|1 cup cornmeal;1 cup flour;2 eggs;1 cup milk;1 tbsp honey|Whisk @3eggs with @4milk and @5honey. Stir into @1cornmeal and @2flour.
Lentil soup|1 cup lentils;4 cups vegetable broth;2 carrots;1 onion;1 tsp cumin|Soften @4onion and @3carrots. Add @5cumin, @1lentils and @2vegetable broth.
Chicken soup|1 lb chicken;6 cups chicken stock;2 cups noodles;2 carrots;1 cup celery|Bring @2chicken stock to a boil. Add @1chicken, @4carrots and @5celery. Stir in @3noodles.
Potato soup|4 potatoes;1 onion;2 cups broth;1 cup cream;1 tbsp chives|Simmer @1potatoes and @2onion in @3broth. Blend with @4cream. Garnish with @5chives.
Chili|1 lb ground beef;2 cups beans;2 cups tomatoes;1 tbsp chili powder;1 tsp cumin|Brown @1ground beef. Add @4chili powder, @5cumin, @3tomatoes and @2beans.
Minestrone|1 cup pasta;2 cups beans;1 zucchini;4 cups stock;2 cups kale|Simmer @3zucchini and @2beans in @4stock. Add @1pasta and @5kale.
Beef stew|2 lb beef;3 potatoes;3 carrots;1 cup red wine;2 cups beef broth|Sear @1beef. Deglaze with @4red wine. Add @5beef broth, @2potatoes and @3carrots.
Corn chowder|3 cups corn;2 potatoes;3 cups milk;1 onion;2 tbsp butter|Sauté @4onion in @5butter. Add @2potatoes, @1corn and @3milk.
Mushroom soup|400 g mushrooms;2 shallots;1 tbsp butter;500 ml broth;100 ml cream|Cook @1mushrooms and @2shallots in @3butter. Add @4broth and @5cream.
Ginger beef|1 lb beef;2 tbsp soy sauce;1 tbsp ginger;2 cloves garlic;1 cup broccoli|Combine @2soy sauce, @3ginger and @4garlic. Stir-fry @1beef and @5broccoli.
Fried rice|2 cups cooked rice;2 eggs;1 cup peas;1 tbsp sesame oil;2 tbsp soy sauce|Scramble @2eggs in @4oil. Add @3peas and @1rice. Season with @5soy sauce.
Chow mein|8 oz noodles;2 cups cabbage;1 carrot;2 tbsp oyster sauce;1 tbsp oil|Heat @5oil. Stir-fry @2cabbage and @3carrot. Toss @1noodles with @4oyster sauce.
Peanut noodles|1 lb noodles;3 tbsp peanut butter;1 tbsp lime juice;2 tbsp soy sauce;1 tsp ginger|Stir @2peanut butter with @3lime juice, @4soy sauce and @5ginger. Toss with @1noodles.
Sweet tofu|12 oz tofu;1 tbsp cornstarch;2 tbsp oil;1 cup pineapple;1 tbsp vinegar|Dust @1tofu with @2cornstarch. Fry in @3oil and stir in @4pineapple and @5vinegar.
Cashew chicken|1 lb chicken breast;1 cup cashews;1 bell pepper;1 tbsp oil;2 tbsp soy sauce|Heat @4oil. Cook @1chicken and @3bell pepper. Toss in @2cashews and @5soy sauce.
Shrimp wok|1 lb shrimp;2 cups snap peas;2 cloves garlic;1 tbsp ginger;1 tbsp sesame oil|Sizzle @3garlic and @4ginger in @5oil. Add @1shrimp and @2snap peas.
Teriyaki|1 lb salmon;2 tbsp soy sauce;2 tbsp mirin;1 tbsp sugar;2 scallions|Simmer @2soy sauce, @3mirin and @4sugar. Glaze @1salmon and garnish with @5scallions.
Chana masala|2 cups chickpeas;1 onion;1 tsp turmeric;2 tsp garam masala;1 cup tomatoes|Soften @2onion. Bloom @3turmeric and @4garam masala before adding @5tomatoes and @1chickpeas.
Red curry|2 tbsp curry paste;1 cup coconut milk;1 cup squash;200 g tofu;2 tbsp basil|Fry @1curry paste. Pour in @2coconut milk. Simmer @3squash and @4tofu. Finish with @5basil.
Dal|1 cup lentils;3 cups water;1 tsp cumin;1 tsp turmeric;1 tbsp ghee|Cook @1lentils in @2water. Toast @3cumin and @4turmeric in @5ghee.
Saag|4 cups spinach;200 g paneer;1 tbsp ghee;2 cloves garlic;1 tsp cumin|Wilt @1spinach. Sauté @4garlic and @5cumin in @3ghee. Fold in @2paneer.
Korma|1 lb chicken breast;1 cup yogurt;1 onion;2 tbsp almonds;1 tsp ginger|Marinate @1chicken in @2yogurt and @5ginger. Blend @3onion with @4almonds.
Green curry|1 tbsp green curry paste;1 cup coconut milk;2 eggplants;1 tbsp fish sauce;1 lime|Stir @1green curry paste into @2coconut milk. Cook @3eggplants and add @4fish sauce and @5lime.
Aloo gobi|2 potatoes;1 cauliflower;1 tsp cumin;1 tsp turmeric;1 tbsp oil|Warm @5oil with @3cumin and @4turmeric. Add @1potatoes and @2cauliflower.
Curry prawns|500 g prawns;1 tsp coriander;2 tsp chili powder;2 tomatoes;1 cup coconut milk|Season @1prawns with @2coriander and @3chili powder. Simmer @4tomatoes in @5coconut milk.
Rye loaf|300 g rye flour;200 g bread flour;350 ml water;10 g salt;5 g yeast|Dissolve @5yeast in @3water. Knead in @1rye flour, @2bread flour and @4salt.
Focaccia|500 g flour;400 ml water;1 tsp yeast;2 tbsp olive oil;1 tbsp rosemary|Stir @3yeast and @2water into @1flour. Drizzle with @4olive oil and scatter @5rosemary.
Dinner rolls|3 cups flour;1 cup milk;1 egg;2 tsp yeast;2 tbsp sugar|Activate @4yeast in @2milk with @5sugar. Knead in @1flour and @3egg.
Sourdough|100 g starter;350 g water;500 g flour;10 g salt;25 g flaxseed|Mix @1starter with @2water. Add @3flour, @4salt and @5flaxseed. Rest 30 minutes.
Pizza dough|500 g flour;325 ml water;7 g yeast;10 g salt;1 tbsp olive oil|Combine @1flour and @4salt. Add @2water, @3yeast and @5oil. Divide into 2 balls.
Naan|2 cups flour;1 cup yogurt;1 tsp yeast;1 tsp salt;2 tbsp ghee|Knead @1flour, @2yogurt, @3yeast and @4salt together. Brush with @5ghee.
Pretzels|4 cups flour;2 tsp yeast;1 tbsp sugar;1 cup water;1 tbsp coarse salt|Dissolve @3sugar and @2yeast in @4water. Add @1flour and finish with @5coarse salt.
Seed loaf|2 cups oats;1 cup sunflower seeds;1 cup water;1 tbsp honey;1 tsp salt|Soak @1oats and @2sunflower seeds in @3water. Stir in @4honey and @5salt.
Greek salad|2 cucumbers;3 tomatoes;1 red onion;1 cup feta cheese;1 tbsp olive oil|Slice @1cucumbers, @2tomatoes and @3red onion. Add @4feta and @5oil.
Caesar|2 cups romaine;1 cup croutons;2 tbsp parmesan;1 tbsp lemon juice;1 tsp mustard|Whisk @4lemon juice with @5mustard. Toss @1romaine with @2croutons and @3parmesan.
Slaw|3 cups cabbage;1 carrot;2 tbsp mayonnaise;1 tbsp vinegar;1 tsp sugar|Shred @1cabbage and @2carrot. Combine @3mayonnaise, @4vinegar and @5sugar.
Vinaigrette|3 tbsp olive oil;1 tbsp red wine vinegar;1 tsp mustard;1 tsp honey;1 shallot|Whisk @2red wine vinegar with @3mustard and @4honey. Stream in @1olive oil and add @5minced shallot.
Tabbouleh|1 cup bulgur;2 cups parsley;2 tomatoes;1 tbsp lemon juice;1 tbsp olive oil|Toss @1bulgur with @2chopped parsley and @3tomatoes. Dress with @4lemon juice and @5oil.
Caprese|3 tomatoes;8 oz mozzarella;1 cup basil;2 tbsp olive oil;1 tsp balsamic vinegar|Alternate @1sliced tomatoes with @2mozzarella. Add @3basil, @4olive oil and @5balsamic vinegar.
Waldorf|2 apples;1 cup celery;1 cup grapes;1 cup walnuts;2 tbsp mayonnaise|Fold @1apples, @2celery, @3grapes and @4walnuts into @5mayonnaise.
Bean salad|1 cup kidney beans;1 cup green beans;1 cup chickpeas;2 tbsp vinegar;1 tbsp honey|Combine @1kidney beans with @2green beans and @3chickpeas. Whisk @4vinegar with @5honey.
Lime cooler|2 oz lime juice;1 tbsp sugar;1 cup soda water;6 mint leaves;1 cup ice|Muddle @4mint leaves with @2sugar and @1lime juice. Top with @3soda water and @5ice.
Spritz|3 oz prosecco;2 oz aperol;1 oz soda;1 orange;1 cup ice|Fill a glass with @5ice. Pour @1prosecco, @2aperol and @3soda over ice. Slice @4orange.
Margarita|2 oz tequila;1 oz lime juice;1 oz triple sec;1 tsp agave;1 cup ice|Shake @1tequila with @2lime juice, @3triple sec, @4agave and @5ice.
Fruit punch|1 cup pineapple juice;2 cups orange juice;1 cup soda;1 lemon;1 cup ice|Mix @1pineapple juice and @2orange juice. Add @3soda, @4sliced lemon and @5ice.
Berry fizz|1 cup berries;1 tbsp sugar;1 tbsp lemon juice;1 cup sparkling water;4 mint leaves|Crush @1berries with @2sugar and @3lemon juice. Add @4sparkling water and @5mint leaves.
Coffee shake|1 cup coffee;1 cup milk;1 tsp cocoa;1 tbsp maple syrup;1 cup ice|Blend @1coffee with @2milk, @3cocoa, @4maple syrup and @5ice.
Mango lassi|1 mango;1 cup yogurt;1 tsp honey;1 tsp cardamom;1 cup milk|Purée @1mango with @2yogurt, @3honey and @5milk. Sprinkle with @4cardamom.
Ginger lemonade|3 lemons;1 tbsp ginger;2 tbsp honey;4 cups water;1 cup ice|Squeeze @1lemons. Steep @2ginger in @4water and add @3honey. Serve over @5ice.
Pulled pork|3 lb pork shoulder;1 onion;1 cup barbecue sauce;2 tbsp vinegar;1 tsp paprika|Rub @1pork shoulder with @5paprika. Layer @2onion, @3barbecue sauce and @4vinegar. Cook 8 hours.
Pot roast|4 lb chuck roast;2 cups broth;4 potatoes;3 carrots;1 onion|Place @1chuck roast over @5onion. Add @3potatoes, @4carrots and @2broth. Cook on low for 8 hours.
Slow salsa chicken|2 lb chicken thighs;2 cups salsa;1 cup corn;1 cup black beans;1 tsp cumin|Coat @1chicken with @2salsa and @5cumin. Fold in @3corn and @4black beans.
Bean stew|2 cups beans;5 cups water;1 onion;2 cloves garlic;1 tsp thyme|Cover @1beans with @2water. Add @3onion, @4garlic and @5thyme.
Short ribs|2 lb short ribs;1 cup beef stock;1 cup wine;2 carrots;2 shallots|Brown @1short ribs. Pour @2beef stock and @3wine over @4carrots and @5shallots.
Slow oats|1 cup steel cut oats;2 cups water;1 cup milk;1 apple;1 tsp cinnamon|Combine @1steel-cut oats with @2water and @3milk. Add @4chopped apple and @5cinnamon.
Lamb stew|1 kg lamb;2 onions;4 potatoes;1 tsp rosemary;500 ml stock|Arrange @1lamb, @2onions and @3potatoes. Sprinkle with @4rosemary and pour in @5stock.
Turkey chili|1 lb turkey;2 cups beans;2 cups tomatoes;1 onion;1 tbsp chili powder|Brown @1turkey with @4onion. Add @2beans, @3tomatoes and @5chili powder.
Overnight oats|2 cups oats;2 cups milk;1 tbsp chia seeds;1 cup yogurt;1 cup berries|Divide @1oats and @3chia seeds among 4 jars. Add @2milk, @4yogurt and @5berries.
Egg bites|12 eggs;1 cup cheddar;1 cup spinach;1 cup milk;1 tsp salt|Whisk @1eggs with @4milk and @5salt. Fold in @2cheddar and @3spinach.
Roasted vegetables|4 carrots;3 potatoes;2 onions;2 tbsp olive oil;1 tsp rosemary|Toss @1carrots, @2potatoes and @3onions with @4oil and @5rosemary. Roast at 425°F.
Turkey wraps|6 tortillas;1 lb turkey;2 cups lettuce;2 tomatoes;3 tbsp mustard|Spread @5mustard over @1tortillas. Layer @2turkey, @3lettuce and @4tomatoes.
Batch rice|6 cups rice;12 cups water;2 tsp salt;1 tbsp butter;1 cup peas|Rinse @1rice. Boil @2water with @3salt. Fold in @4butter and @5peas.
Protein boxes|8 eggs;4 apples;1 cup almonds;1 cup hummus;4 carrots|Boil @1eggs. Cut @2apples and @5carrots. Pack with @3almonds and @4hummus.
Breakfast burritos|8 tortillas;8 eggs;1 cup cheddar;2 cups beans;1 cup salsa|Scramble @2eggs with @3cheddar. Fill @1tortillas with eggs, @4beans and @5salsa.
Granola|4 cups oats;1 cup pecans;1 cup coconut;2 tbsp honey;1 tsp cinnamon|Combine @1oats, @2pecans and @3coconut. Coat with @4honey and @5cinnamon.
Cheesecake|2 cups crumbs;4 tbsp butter;16 oz cream cheese;2 eggs;1 cup sugar|Mix @1crumbs with @2melted butter. Beat @3cream cheese with @5sugar and @4eggs.
Apple pie|6 apples;1 cup sugar;1 tsp cinnamon;2 tbsp flour;1 pie crust|Toss @1apples with @2sugar, @3cinnamon and @4flour. Fill @5pie crust.
Vanilla pudding|2 cups milk;2 tbsp cornstarch;1 cup sugar;2 egg yolks;1 tsp vanilla|Whisk @2cornstarch and @3sugar into @1milk. Temper @4egg yolks. Stir in @5vanilla.
Tiramisu|12 ladyfingers;1 cup espresso;1 cup mascarpone;2 tbsp cocoa;1 cup cream|Dip @1ladyfingers into @2espresso. Beat @3mascarpone with @5cream. Dust with @4cocoa.
Fruit crumble|4 cups berries;1 cup oats;1 cup flour;4 tbsp butter;1 cup sugar|Place @1berries in a 9 × 13-inch pan. Rub @4butter into @3flour, @2oats and @5sugar.
Mousse|200 g chocolate;2 eggs;1 cup cream;2 tbsp sugar;1 tsp vanilla|Melt @1chocolate. Beat @2eggs with @4sugar. Whip @3cream with @5vanilla.
Rice pudding|1 cup rice;4 cups milk;1 tsp cinnamon;1 cup raisins;2 tbsp sugar|Simmer @1rice in @2milk. Stir in @5sugar, @3cinnamon and @4raisins.
Lemon tart|1 tart shell;3 eggs;1 cup lemon juice;1 cup sugar;4 tbsp butter|Beat @2eggs with @4sugar and @3lemon juice. Whisk in @5butter. Fill @1tart shell.
Pancakes|1½ cups flour;1 tbsp sugar;1 tsp baking powder;1 cup milk;1 egg|Combine @1flour, @2sugar and @3baking powder. Beat @5egg with @4milk.
Hummus|2 cups chickpeas;¼ cup tahini;2 cloves garlic;1 tbsp lemon juice;1 tsp cumin|Blend @1chickpeas with @2tahini, @3garlic and @4lemon juice. Dust with @5cumin.
Smoothie|½ cup oats;1 banana;1 cup milk;1 tbsp peanut butter;1 tsp honey|Blend @2banana, @1oats, @3milk, @4peanut butter and @5honey for 30 seconds.
Guacamole|3 avocados;½ red onion;2 tbsp cilantro;1 tbsp lime juice;1 tsp salt|Mash @1avocados. Mix in @2red onion, @3chopped cilantro, @4lime juice and @5salt.
Trail mix|1 cup cashews;½ cup raisins;1 cup peanuts;¼ cup chocolate chips;½ cup almonds|Mix @1cashews with @5almonds, @3peanuts, @2raisins and @4chocolate chips.
Shrimp tacos|1.5 lb shrimp;8 tortillas;2 cups cabbage;1 tbsp lime juice;1 tsp cumin|Toss @1shrimp with @4lime juice and @5cumin. Fill @2tortillas with shrimp and @3cabbage.
Couscous|1 cup couscous;1¼ cups water;1 tbsp olive oil;½ cup parsley;1 lemon|Pour @2water over @1couscous. Fluff with @3olive oil and @4parsley. Squeeze @5lemon.
Potato salad|2 lb potatoes;½ cup mayonnaise;1 tbsp mustard;2 eggs;1 cup celery|Boil @1potatoes and @4eggs. Stir @2mayonnaise and @3mustard together. Fold in @5celery.
`.trim().split("\n")
